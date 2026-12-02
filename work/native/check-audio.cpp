// Teste local: dois aplicativos de teste reproduzem tons baixos por quatro segundos.
#include "TelaEmDuplaCapture.cpp"
#include <mmsystem.h>
#include <cmath>
#include <iostream>
#pragma comment(lib, "winmm.lib")

int tone(int hz) {
    HWND test = CreateWindowExW(0, L"STATIC", L"TelaEmDupla | teste de áudio",
        WS_OVERLAPPEDWINDOW, 20, 20, 200, 100, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
    ShowWindow(test, SW_SHOWNOACTIVATE);
    WAVEFORMATEX fmt{WAVE_FORMAT_PCM,1,48000,96000,2,16,0};
    HWAVEOUT out{};
    if (waveOutOpen(&out, WAVE_MAPPER, &fmt, 0, 0, CALLBACK_NULL) != MMSYSERR_NOERROR) return 2;
    std::vector<short> sample(48000 * 4);
    for (size_t i=0; i<sample.size(); ++i) sample[i] = short(210 * sin(2*3.14159265359*hz*i/48000));
    WAVEHDR wave{};
    wave.lpData = reinterpret_cast<char*>(sample.data());
    wave.dwBufferLength = DWORD(sample.size()*2);
    if (waveOutPrepareHeader(out, &wave, sizeof(wave)) || waveOutWrite(out, &wave, sizeof(wave))) return 3;
    while (!(wave.dwFlags & WHDR_DONE)) {
        MSG msg;
        while (PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)) DispatchMessageW(&msg);
        Sleep(15);
    }
    waveOutUnprepareHeader(out,&wave,sizeof(wave));
    waveOutClose(out);
    return 0;
}

struct TestPlayer {
    PROCESS_INFORMATION process{};
    TestPlayer(const wchar_t* exe, int hz) {
        std::wstring args = L"\"" + std::wstring(exe) + L"\" " + std::to_wstring(hz);
        STARTUPINFOW info{sizeof(info)};
        check_bool(CreateProcessW(exe,args.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,nullptr,nullptr,&info,&process));
    }
    ~TestPlayer() { WaitForSingleObject(process.hProcess,5500); CloseHandle(process.hThread); CloseHandle(process.hProcess); }
};

struct TestWindow { DWORD pid; HWND found; };
BOOL CALLBACK findTest(HWND hwnd, LPARAM param) {
    auto& target = *reinterpret_cast<TestWindow*>(param);
    DWORD pid=0;
    GetWindowThreadProcessId(hwnd,&pid);
    if (pid == target.pid && IsWindowVisible(hwnd)) { target.found=hwnd; return FALSE; }
    return TRUE;
}

double amplitude(const std::vector<unsigned char>& data,int hz) {
    const size_t frames = data.size()/4;
    if (!frames) return 0;
    double real=0,imag=0;
    for (size_t i=0;i<frames;++i) {
        short s; memcpy(&s,&data[i*4],sizeof(s));
        double phase=2*3.14159265359*hz*i/48000;
        real+=s*cos(phase); imag+=s*sin(phase);
    }
    return 2*std::hypot(real,imag)/frames;
}

int wmain(int argc, wchar_t** argv) {
    if (argc==2) return tone(_wtoi(argv[1]));
    try {
        init_apartment(apartment_type::multi_threaded);
        wchar_t exe[MAX_PATH]; GetModuleFileNameW(nullptr,exe,MAX_PATH);
        TestPlayer target(exe,440), other(exe,990);
        TestWindow win{target.process.dwProcessId,nullptr};
        for (int i=0;i<60 && !win.found;++i) { EnumWindows(findTest,reinterpret_cast<LPARAM>(&win)); Sleep(20); }
        if (!win.found) throw std::runtime_error("Janela de teste ausente");
        auto factory=get_activation_factory<GraphicsCaptureItem,IGraphicsCaptureItemInterop>();
        GraphicsCaptureItem picked{nullptr};
        check_hresult(factory->CreateForWindow(win.found,guid_of<GraphicsCaptureItem>(),put_abi(picked)));
        HWND exact=nullptr;
        check_hresult(picked.as<IWindowGraphicsCaptureItemInterop>()->GetWindow(&exact));
        DWORD pid=0; GetWindowThreadProcessId(exact,&pid);
        if (pid != win.pid) throw std::runtime_error("Janela incorreta");
        std::thread capture(collectSound,pid);
        std::vector<unsigned char> recorded;
        for (int i=0;i<36;++i) {
            Sleep(50);
            std::lock_guard guard(audioLock);
            recorded.insert(recorded.end(),audioBytes.begin(),audioBytes.end()); audioBytes.clear();
        }
        quitting=true; capture.join();
        const double included=amplitude(recorded,440), excluded=amplitude(recorded,990);
        std::cout<<"frames="<<recorded.size()/4<<" selected440="<<included<<" other990="<<excluded<<" failed="<<audioFailed.load()<<"\n";
        return (!audioFailed && included>1 && included>20*excluded) ? 0 : 1;
    } catch(const hresult_error& e) { std::wcerr<<e.message().c_str()<<L" ("<<std::hex<<unsigned(e.code().value)<<L")\n"; return 1; }
      catch(const std::exception& e) { std::cerr<<e.what()<<"\n"; return 1; }
}
