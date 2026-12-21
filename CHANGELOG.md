# Changelog
## 0.1.5
- Boards now show the right time from power-on, before Wi-Fi: the board's boot-time RTC script was skipped on Kidbright boards (it only accepted the name MaixCAM-Pro; now it also accepts KidBright-uAi-Plus), so the clock stayed at 1970 until the board was online. On connect the extension checks this and offers to enable it; also "Use RTC Time at Board Power-On" (right-click the board). Keeps a backup of the original script.
- RTC messages no longer say "UTC" (the RTC keeps the board's local time).
## 0.1.4
- Install Runtime menu trimmed to two items: Install / Update Runtime and Reinstall Runtime (force).
- English and Thai UI. Follows the VS Code display language by default; switch any time with "Change Language / เปลี่ยนภาษา" (Devices bar `...` menu) or the `kidbright.language` setting (auto / en / th). Settings descriptions localized via package.nls.
## 0.1.3
- Install Runtime now runs the board's own installer (Settings app `install_runtime`, board needs internet) with live output; "force reinstall" deletes /maixapp/maixcam_lib.version first. Shows the installed runtime version. Warns and offers Wi-Fi setup when the board is offline. Library (.whl) options moved under "advanced".
## 0.1.2
- Install Runtime button (📦 on the Devices bar, or right-click the board): shows the board's runtime version and the latest one; install the latest release (downloaded by the PC, sent over SSH, pip install), a local .whl file, or a runtime package with the board's own update command (with progress). Offers a board reboot afterwards.
## 0.1.1
- Wi-Fi setup shows a list of nearby networks to pick from (scanned by the connected board, or by the PC on Windows), with signal, security and band; refresh button; type a name for hidden networks. Security type is filled in automatically.
## 0.1.0
First release.
- Find Kidbright uAI Plus boards on the local network (mDNS, `kidbright-xxxx.local`) or connect by IP.
- Run the current file or a whole project (folder with main.py), stop, see logs and live image preview (📷 save image).
- Examples panel (Basic, Camera, Vision, AI, Hardware, Communication: UDP, TCP, MQTT, UDP group project), add your own folders.
- Install a project as an app on the board.
- Board File Manager (SFTP) and built-in board Terminal.
- Wi-Fi: show a Wi-Fi QR code or connect the board directly; green 📡 button when the board is on Wi-Fi.
- Set the board clock automatically once online and save it to the BM8563 RTC.
- IntelliSense for the `maix` module (bundled type stubs).
