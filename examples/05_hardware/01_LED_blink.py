# กระพริบ LED บนบอร์ด (ขา A14) ผ่าน GPIO อ้างอิง MaixPy examples/peripheral/gpio
from maix import gpio, pinmap, time, err, app

err.check_raise(pinmap.set_pin_function("A14", "GPIOA14"), "set pin failed")
led = gpio.GPIO("GPIOA14", gpio.Mode.OUT)
led.value(0)

while not app.need_exit():
    led.toggle()
    time.sleep_ms(500)
