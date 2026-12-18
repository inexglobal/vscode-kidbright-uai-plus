# MQTT Publish: ส่งข้อความขึ้น broker ให้ทุกบอร์ดที่ subscribe topic เดียวกันได้รับ (ต้องต่ออินเทอร์เน็ต หรือใช้ broker ในวงแลน) อ้างอิง MaixPy examples/network/mqtt_sub_pub.py
import json, socket
from maix import app, time
import paho.mqtt.client as mqtt  # มากับระบบของบอร์ด (รุ่นเก่า: ssh เข้าบอร์ดแล้วสั่ง pip install paho-mqtt)

BROKER = "test.mosquitto.org"  # broker สาธารณะสำหรับทดสอบ (เหมือนตัวอย่างของ MaixPy) หรือใส่ IP ของ Mosquitto ในวงแลน
PORT = 1883
TOPIC = "kidbright/uai/demo"   # เปลี่ยนเป็นชื่อเฉพาะของห้องเรียน ไม่ให้ชนกับคนอื่น
NAME = socket.gethostname()

def new_client(client_id):
    try:  # paho-mqtt 2.x
        return mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
    except AttributeError:  # paho-mqtt 1.x
        return mqtt.Client(client_id=client_id)

connected = False
def on_connect(client, userdata, flags, rc, properties=None):
    global connected
    print("connected, rc =", rc)
    connected = True

client = new_client(f"{NAME}-pub")
client.on_connect = on_connect
client.connect(BROKER, PORT, keepalive=60)
client.loop_start()

t0 = time.ticks_ms()
while not connected and not app.need_exit():
    if time.ticks_ms() - t0 > 5000:
        raise SystemExit(f"ต่อ {BROKER} ไม่ได้ภายใน 5 วินาที ตรวจว่าบอร์ดออกอินเทอร์เน็ตได้")
    time.sleep_ms(100)
print(f"publishing to {BROKER} topic {TOPIC}")

count = 0
while not app.need_exit():
    payload = json.dumps({"from": NAME, "count": count, "ms": time.ticks_ms()})
    client.publish(TOPIC, payload, qos=0)
    print("pub ->", payload)
    count += 1
    time.sleep(1)

client.loop_stop()
client.disconnect()
