# MQTT Subscribe: รับข้อความจาก topic แล้วแสดงบนจอ (คู่กับ MQTT Publish)
import socket
from maix import app, display, image, time
import paho.mqtt.client as mqtt  # มากับระบบของบอร์ด (รุ่นเก่า: ssh เข้าบอร์ดแล้วสั่ง pip install paho-mqtt)

BROKER = "test.mosquitto.org"
PORT = 1883
TOPIC = "kidbright/uai/demo"   # ต้องตรงกับฝั่ง Publish
NAME = socket.gethostname()

disp = display.Display()
lines = [f"MQTT {TOPIC}"]
dirty = True

def on_connect(client, userdata, flags, rc, properties=None):
    print("connected, rc =", rc)
    client.subscribe(TOPIC)

def on_message(client, userdata, msg):
    global dirty
    text = msg.payload.decode(errors="replace")
    print(f"[{msg.topic}] {text}")
    lines.append(text[:40])
    dirty = True

def new_client(client_id):
    try:  # paho-mqtt 2.x
        return mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
    except AttributeError:  # paho-mqtt 1.x
        return mqtt.Client(client_id=client_id)

client = new_client(f"{NAME}-sub")
client.on_connect = on_connect
client.on_message = on_message
client.connect(BROKER, PORT, keepalive=60)
client.loop_start()  # รับข้อความใน thread แยก

while not app.need_exit():
    if dirty:
        img = image.Image(disp.width(), disp.height())
        for i, t in enumerate(lines[-8:]):
            img.draw_string(8, 8 + i * 28, t, image.COLOR_WHITE, scale=1.3)
        disp.show(img)
        dirty = False
    time.sleep_ms(50)

client.loop_stop()
client.disconnect()
