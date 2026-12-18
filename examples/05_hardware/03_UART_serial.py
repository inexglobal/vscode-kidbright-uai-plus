# สื่อสารผ่าน UART (Serial) 115200: ส่งข้อความ แล้วส่งข้อมูลที่ได้รับกลับ (echo) อ้างอิง MaixPy examples/peripheral/uart
from maix import app, uart, pinmap, time, err

# UART0: ขา A16 = TX, A17 = RX
pin_function = {"A16": "UART0_TX", "A17": "UART0_RX"}
device = "/dev/ttyS0"

for pin, func in pin_function.items():
    err.check_raise(pinmap.set_pin_function(pin, func), f"Failed set pin {pin} function to {func}")

serial = uart.UART(device, 115200)
serial.write_str("hello from KidBright uAI Plus\r\n")
print("waiting for data on", device)

while not app.need_exit():
    data = serial.read()
    if data:
        print("received:", data)
        serial.write(data)  # ส่งกลับ
    time.sleep_ms(1)
