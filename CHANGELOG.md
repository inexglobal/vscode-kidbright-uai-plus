# Changelog
## 0.1.11
- Fix: Run Project button in the editor title bar failed with "main.py not found" (it received the file path, not its folder).
## 0.1.10
- Run Project button in the editor title bar, status bar, and Preview; shortcut F6. Finds the nearest folder with main.py from the open file.
## 0.1.9
- Project examples (folders with main.py): copy whole folder / run as project. New UDP Group project with lib/kbnet.py (group number + topics).
## 0.1.8
- Examples aligned with official MaixPy examples for MaixCAM Pro: added YOLO11, face detection, hand landmarks, AprilTag, line tracking, touchscreen, UART, servo PWM; LED pin and classifier resize fixed; MQTT uses test.mosquitto.org with connect check.
## 0.1.7
- Communication examples for board-to-board messaging: UDP broadcast sender/receiver, TCP server/client, MQTT publish/subscribe.
## 0.1.6
- Open / Run from PC: open or run .py files and project folders anywhere on the PC, with a recent list. Explorer right-click "Run File on Board" for .py files.
## 0.1.5
- Install Project as App: creates/updates app.yaml, packages dist/maix-<id>-v<version>.zip (MaixVision format) and installs it on the board.
## 0.1.4
- Examples panel with 8 basic MaixPy examples; add your own via `kidbright.examplesFolders`.
## 0.1.3
- Preview: 📷 Save button saves the current frame from the board (JPEG/PNG).
## 0.1.2
- Icons now show the real KidBright uAI Plus board.
## 0.1.1
- Renamed to Kidbright uAI Plus; default mDNS prefix is now `kidbright` (finds kidbright-xxxx.local). Prefix accepts a comma-separated list.
## 0.1.0
- First MVP: mDNS discovery, connect by IP, Run file / Run project, Stop, output log, live image preview, SSH terminal, scp upload, install app package.
