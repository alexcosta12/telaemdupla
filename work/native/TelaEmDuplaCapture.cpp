#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <winsock2.h>
#include <windows.h>
#include <shobjidl.h>
#include <d3d11.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <windows.graphics.capture.interop.h>
#include <gdiplus.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <filesystem>
#include <fstream>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

using namespace winrt;
using namespace winrt::Windows::Graphics::Capture;
using namespace winrt::Windows::Graphics::DirectX;
namespace fs = std::filesystem;
constexpr UINT Pick = WM_APP + 1, SourceClosed = WM_APP + 2;
HWND owner;
fs::path portFile;
std::string key;
std::atomic<bool> quitting{false};
std::atomic<ULONGLONG> lastRequest;
std::mutex frameLock;
std::shared_ptr<const std::vector<unsigned char>> latest;
uint64_t sequence = 0;
int qualityHeight = 720;
bool withSound = false;
std::atomic<bool> audioFailed{false};
std::mutex audioLock;
std::vector<unsigned char> audioBytes;
std::thread audioThread;

struct AudioActivation : implements<AudioActivation, IActivateAudioInterfaceCompletionHandler> {
    handle ready{CreateEventW(nullptr, TRUE, FALSE, nullptr)};
    HRESULT __stdcall ActivateCompleted(IActivateAudioInterfaceAsyncOperation*) noexcept override {
        SetEvent(ready.get());
        return S_OK;
    }
};

com_ptr<IAudioClient> applicationAudio(DWORD pid) {
    AUDIOCLIENT_ACTIVATION_PARAMS params{};
    params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    params.ProcessLoopbackParams = {pid, PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE};
    PROPVARIANT activation{};
    activation.vt = VT_BLOB;
    activation.blob = {sizeof(params), reinterpret_cast<BYTE*>(&params)};
    auto callback = make_self<AudioActivation>();
    com_ptr<IActivateAudioInterfaceAsyncOperation> operation;
    check_hresult(ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
        __uuidof(IAudioClient), &activation, callback.get(), operation.put()));
    if (WaitForSingleObject(callback->ready.get(), 10000) != WAIT_OBJECT_0)
        throw std::runtime_error("audio activation timeout");
    HRESULT result{};
    com_ptr<IUnknown> activated;
    check_hresult(operation->GetActivateResult(&result, activated.put()));
    check_hresult(result);
    return activated.as<IAudioClient>();
}

void collectSound(DWORD pid) {
    try {
        init_apartment(apartment_type::multi_threaded);
        auto client = applicationAudio(pid);
        WAVEFORMATEX pcm{WAVE_FORMAT_PCM,2,48000,192000,4,16,0};
        check_hresult(client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_LOOPBACK,
            1000000,0,&pcm,nullptr));
        com_ptr<IAudioCaptureClient> reader;
        check_hresult(client->GetService(__uuidof(IAudioCaptureClient),reader.put_void()));
        check_hresult(client->Start());
        while (!quitting) {
            Sleep(10);
            UINT32 count = 0;
            check_hresult(reader->GetNextPacketSize(&count));
            while (count && !quitting) {
                BYTE* samples = nullptr; DWORD flags = 0;
                check_hresult(reader->GetBuffer(&samples,&count,&flags,nullptr,nullptr));
                const size_t length = size_t(count)*pcm.nBlockAlign;
                {
                    std::lock_guard guard(audioLock);
                    if (audioBytes.size() + length > 96000) audioBytes.clear();
                    if (flags & AUDCLNT_BUFFERFLAGS_SILENT) audioBytes.insert(audioBytes.end(),length,0);
                    else audioBytes.insert(audioBytes.end(),samples,samples+length);
                }
                check_hresult(reader->ReleaseBuffer(count));
                check_hresult(reader->GetNextPacketSize(&count));
            }
        }
        client->Stop();
    } catch (...) { audioFailed = true; }
}
SOCKET listener = INVALID_SOCKET;
std::thread server;
GraphicsCaptureItem item{nullptr};
GraphicsCaptureSession captureSession{nullptr};
Direct3D11CaptureFramePool pool{nullptr};
winrt::Windows::Graphics::DirectX::Direct3D11::IDirect3DDevice device{nullptr};
com_ptr<ID3D11Device> gpu;
com_ptr<ID3D11DeviceContext> context;
com_ptr<ID3D11Texture2D> staging;
winrt::Windows::Graphics::SizeInt32 poolSize{};

bool sendAll(SOCKET socket, const char* p, size_t n) {
    while (n) {
        const int count = send(socket, p, static_cast<int>(std::min<size_t>(n, 65536)), 0);
        if (count <= 0) return false;
        p += count;
        n -= count;
    }
    return true;
}

void serveClient(SOCKET socket) {
    DWORD timeout = 1200;
    setsockopt(socket, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<char*>(&timeout), sizeof(timeout));
    setsockopt(socket, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<char*>(&timeout), sizeof(timeout));
    std::string request;
    char buf[1024];
    while (request.size() < 8192 && request.find("\r\n\r\n") == std::string::npos) {
        int n = recv(socket, buf, sizeof(buf), 0);
        if (n <= 0) return;
        request.append(buf, n);
    }
    const std::string prefix = "GET /" + key + "/frame/";
    std::shared_ptr<const std::vector<unsigned char>> data;
    std::string status = "404 Not Found";
    uint64_t frameId = 0;
    if (request.rfind("POST /" + key + "/stop HTTP/1.", 0) == 0) {
        status = "204 No Content";
        PostMessageW(owner, WM_CLOSE, 0, 0);
    } else if (withSound && request.rfind("GET /" + key + "/audio HTTP/1.", 0) == 0) {
        auto batch = std::make_shared<std::vector<unsigned char>>();
        { std::lock_guard guard(audioLock); batch->swap(audioBytes); }
        if (!batch->empty()) data = batch;
        status = audioFailed ? "503 Audio unavailable" : data ? "200 OK" : "204 No Content";
    } else if (request.rfind(prefix, 0) == 0) {
        const size_t end = request.find(' ', prefix.size());
        if (end == std::string::npos || end - prefix.size() > 20) return;
        lastRequest = GetTickCount64();
        std::lock_guard guard(frameLock);
        frameId = sequence;
        if (latest && request.substr(prefix.size(), end-prefix.size()) != std::to_string(frameId)) data = latest;
        status = data ? "200 OK" : "204 No Content";
    }
    const auto headers = "HTTP/1.1 " + status + "\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: " +
        (request.rfind(prefix,0)==0 ? "image/jpeg" : "application/octet-stream") + "\r\nX-Frame: " +
        std::to_string(frameId) + "\r\nContent-Length: " + std::to_string(data ? data->size() : 0) + "\r\n\r\n";
    if (sendAll(socket, headers.data(), headers.size()) && data)
        sendAll(socket, reinterpret_cast<const char*>(data->data()), data->size());
}

void startServer() {
    listener = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (listener == INVALID_SOCKET || bind(listener, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) ||
        listen(listener, 2)) throw std::runtime_error("loopback");
    int length = sizeof(addr);
    if (getsockname(listener, reinterpret_cast<sockaddr*>(&addr), &length)) throw std::runtime_error("port");
    const auto tmp = fs::path(portFile.wstring() + L".tmp");
    { std::ofstream out(tmp); out << ntohs(addr.sin_port); if (!out) throw std::runtime_error("file"); }
    fs::rename(tmp, portFile);
    lastRequest = GetTickCount64();
    server = std::thread([] {
        while (!quitting) {
            SOCKET client = accept(listener, nullptr, nullptr);
            if (client == INVALID_SOCKET) break;
            try { serveClient(client); } catch (...) {}
            closesocket(client);
        }
    });
}

void startCapture() {
    check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, gpu.put(), nullptr, context.put()));
    auto dxgi = gpu.as<IDXGIDevice>();
    com_ptr<IInspectable> wrapped;
    check_hresult(CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), wrapped.put()));
    device = wrapped.as<decltype(device)>();
    poolSize = item.Size();
    pool = Direct3D11CaptureFramePool::CreateFreeThreaded(device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, poolSize);
    captureSession = pool.CreateCaptureSession(item);
    item.Closed([](auto&&, auto&&) { PostMessageW(owner, SourceClosed, 0, 0); });
    captureSession.StartCapture();
    if (withSound) {
        auto windowItem = item.try_as<IWindowGraphicsCaptureItemInterop>();
        HWND selected = nullptr;
        DWORD pid = 0;
        if (windowItem && SUCCEEDED(windowItem->GetWindow(&selected)) && selected)
            GetWindowThreadProcessId(selected, &pid);
        if (pid) audioThread = std::thread(collectSound, pid);
        else audioFailed = true;
    }
    SetWindowTextW(owner, L"TelaEmDupla — compartilhando");
    SetWindowTextW(GetDlgItem(owner, 1), L"Captura ativa. Feche esta janela para encerrar.");
}

void publishFrame() {
    auto frame = pool.TryGetNextFrame();
    if (!frame) return;
    const auto size = frame.ContentSize();
    if (size.Width <= 0 || size.Height <= 0) return;
    if (size.Width != poolSize.Width || size.Height != poolSize.Height) {
        frame.Close(); poolSize = size;
        pool.Recreate(device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size);
        staging = nullptr;
        return;
    }
    auto access = frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
    com_ptr<ID3D11Texture2D> texture;
    check_hresult(access->GetInterface(__uuidof(ID3D11Texture2D), texture.put_void()));
    if (!staging) {
        D3D11_TEXTURE2D_DESC desc{};
        texture->GetDesc(&desc);
        desc.Usage = D3D11_USAGE_STAGING;
        desc.BindFlags = desc.MiscFlags = 0;
        desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        check_hresult(gpu->CreateTexture2D(&desc, nullptr, staging.put()));
    }
    context->CopyResource(staging.get(), texture.get());
    D3D11_MAPPED_SUBRESOURCE mapped{};
    check_hresult(context->Map(staging.get(), 0, D3D11_MAP_READ, 0, &mapped));
    const double scale = std::min({1.0, (16.0 * qualityHeight / 9.0) / size.Width, double(qualityHeight) / size.Height});
    const int w = std::max(1, int(size.Width * scale)), h = std::max(1, int(size.Height * scale));
    Gdiplus::Bitmap scaled(w, h, PixelFormat24bppRGB);
    Gdiplus::Status drawStatus;
    {
        Gdiplus::Bitmap src(size.Width, size.Height, mapped.RowPitch, PixelFormat32bppRGB, static_cast<BYTE*>(mapped.pData));
        Gdiplus::Graphics graphics(&scaled);
        graphics.SetInterpolationMode(Gdiplus::InterpolationModeBilinear);
        drawStatus = graphics.DrawImage(&src, 0, 0, w, h);
    }
    context->Unmap(staging.get(), 0);
    if (drawStatus != Gdiplus::Ok) throw std::runtime_error("scale");
    com_ptr<IStream> encoded;
    check_hresult(CreateStreamOnHGlobal(nullptr, TRUE, encoded.put()));
    const CLSID jpeg = {0x557cf401, 0x1a04, 0x11d3, {0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    if (scaled.Save(encoded.get(), &jpeg, nullptr) != Gdiplus::Ok) throw std::runtime_error("jpeg");
    STATSTG stat{};
    check_hresult(encoded->Stat(&stat, STATFLAG_NONAME));
    auto data = std::make_shared<std::vector<unsigned char>>(stat.cbSize.LowPart);
    check_hresult(encoded->Seek({}, STREAM_SEEK_SET, nullptr));
    ULONG n = 0;
    check_hresult(encoded->Read(data->data(), static_cast<ULONG>(data->size()), &n));
    if (n != data->size()) return;
    std::lock_guard guard(frameLock);
    latest = std::move(data);
    ++sequence;
}

fire_and_forget selectItem() {
    try {
        if (!GraphicsCaptureSession::IsSupported()) throw std::runtime_error("unsupported");
        GraphicsCapturePicker picker;
        check_hresult(picker.as<IInitializeWithWindow>()->Initialize(owner));
        item = co_await picker.PickSingleItemAsync();
        if (quitting) co_return;
        if (!item) { PostMessageW(owner, WM_CLOSE, 0, 0); co_return; }
        startCapture();
    } catch (...) { PostMessageW(owner, WM_CLOSE, 0, 0); }
}

LRESULT CALLBACK windowProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
    case Pick: selectItem(); return 0;
    case WM_TIMER:
        if (GetTickCount64() - lastRequest.load() > 30000) PostMessageW(hwnd, WM_CLOSE, 0, 0);
        else if (captureSession) {
            try { publishFrame(); } catch (...) { PostMessageW(hwnd, WM_CLOSE, 0, 0); }
        }
        return 0;
    case SourceClosed: PostMessageW(hwnd, WM_CLOSE, 0, 0); return 0;
    case WM_DESTROY: quitting = true; PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
    std::array<wchar_t, 32768> exe{};
    GetModuleFileNameW(nullptr, exe.data(), DWORD(exe.size()));
    const auto dir = fs::path(exe.data()).parent_path();
    { std::ifstream input(dir / L"TelaEmDupla.request"); input >> key;
      int h=720,sound=0; if (input >> h >> sound) {
          if (h == 480 || h == 720 || h == 1080) qualityHeight = h;
          withSound = sound == 1;
      } }
    if (key.size() != 32 || key.find_first_not_of("0123456789abcdef") != std::string::npos) return 1;
    portFile = dir / ("TelaEmDupla-" + key + ".port");
    WSADATA ws{};
    if (WSAStartup(MAKEWORD(2,2), &ws)) return 2;
    Gdiplus::GdiplusStartupInput gdip;
    ULONG_PTR token{};
    if (Gdiplus::GdiplusStartup(&token, &gdip, nullptr) != Gdiplus::Ok) return 3;
    int code = 0;
    try {
        init_apartment(apartment_type::single_threaded);
        WNDCLASSW klass{};
        klass.lpfnWndProc = windowProc;
        klass.hInstance = instance;
        klass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
        klass.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
        klass.lpszClassName = L"TelaEmDuplaCaptureOwner";
        RegisterClassW(&klass);
        RECT pos{};
        GetWindowRect(GetForegroundWindow(), &pos);
        owner = CreateWindowExW(0, klass.lpszClassName, L"TelaEmDupla — seletor do Windows",
            WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU, std::max<LONG>(0,(pos.left+pos.right-440)/2),
            std::max<LONG>(0,(pos.top+pos.bottom-110)/2), 440, 110, nullptr, nullptr, instance, nullptr);
        if (!owner) throw std::runtime_error("window");
        auto label = CreateWindowW(L"STATIC", L"Escolha a janela ou tela no seletor do Windows.",
            WS_CHILD | WS_VISIBLE, 16, 18, 395, 42, owner, reinterpret_cast<HMENU>(1), instance, nullptr);
        SendMessageW(label, WM_SETFONT, reinterpret_cast<WPARAM>(GetStockObject(DEFAULT_GUI_FONT)), TRUE);
        startServer();
        ShowWindow(owner, SW_SHOWNORMAL);
        SetForegroundWindow(owner);
        SetTimer(owner, 1, 80, nullptr);
        PostMessageW(owner, Pick, 0, 0);
        MSG msg{};
        while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
        if (captureSession) captureSession.Close();
        if (pool) pool.Close();
        captureSession = nullptr; pool = nullptr; item = nullptr;
    } catch (...) { code = 4; }
    quitting = true;
    if (audioThread.joinable()) audioThread.join();
    if (listener != INVALID_SOCKET) closesocket(listener);
    if (server.joinable()) server.join();
    std::error_code ec;
    fs::remove(portFile, ec);
    Gdiplus::GdiplusShutdown(token);
    WSACleanup();
    return code;
}
