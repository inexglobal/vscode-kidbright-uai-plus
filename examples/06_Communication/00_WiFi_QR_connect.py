# สแกน QR Code ของ Wi-Fi (รูปแบบ WIFI:T:WPA;S:ชื่อ;P:รหัส;; เช่นจากปุ่ม 📡 ใน VS Code หรือแชร์จากมือถือ) แล้วเชื่อมต่อทันที
from maix import camera, display, image, network, app, err, time


def parse_wifi_qr(text):
    """แปลง WIFI:T:WPA;S:ssid;P:pass;; เป็น dict รองรับตัว escape \\ ; , : " """
    if not text.startswith("WIFI:"):
        return None
    fields, key, val, i, body = {}, "", "", 0, text[5:]
    reading_key = True
    while i < len(body):
        c = body[i]
        if c == "\\" and i + 1 < len(body):  # ตัวถัดไปเป็นตัวอักษรธรรมดา
            if reading_key:
                key += body[i + 1]
            else:
                val += body[i + 1]
            i += 2
            continue
        if reading_key and c == ":":
            reading_key = False
        elif not reading_key and c == ";":
            fields[key] = val
            key, val, reading_key = "", "", True
        elif reading_key:
            key += c
        else:
            val += c
        i += 1
    return fields if "S" in fields else None


cam = camera.Camera(320, 240)
disp = display.Display()
status = "Show Wi-Fi QR code to camera"

while not app.need_exit():
    img = cam.read()
    for qr in img.find_qrcodes():
        x, y, w, h = qr.rect()
        img.draw_rect(x, y, w, h, image.COLOR_GREEN, 2)
        info = parse_wifi_qr(qr.payload())
        if not info:
            continue
        ssid, password = info["S"], info.get("P", "")
        img.draw_string(4, 30, f"Connecting {ssid}...", image.COLOR_YELLOW, scale=1.3)
        disp.show(img)
        print("connect to", ssid)
        wifi = network.wifi.Wifi()
        e = wifi.connect(ssid, password, wait=True, timeout=60)
        if e == err.Err.ERR_NONE:
            status = f"Connected {ssid} IP {wifi.get_ip()}"
            print(status)
        else:
            status = f"Connect {ssid} failed: {e}"
            print(status)
    img.draw_string(4, 4, status, image.COLOR_WHITE, scale=1.2)
    disp.show(img)
