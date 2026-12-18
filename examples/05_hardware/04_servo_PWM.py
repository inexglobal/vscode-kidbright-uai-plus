# หมุนเซอร์โวไป-กลับด้วย PWM 50Hz (ต่อสายสัญญาณเซอร์โวที่ขา A19) อ้างอิง MaixPy examples/peripheral/pwm
from maix import pwm, time, pinmap, err, app

SERVO_FREQ = 50        # 50Hz = 20ms
SERVO_MIN_DUTY = 2.5   # 0.5ms
SERVO_MAX_DUTY = 12.5  # 2.5ms

pin_name, pwm_id = "A19", 7  # ขา A19 = PWM7

err.check_raise(pinmap.set_pin_function(pin_name, f"PWM{pwm_id}"), "set pinmap failed")

def percent_to_duty(percent):
    return (SERVO_MAX_DUTY - SERVO_MIN_DUTY) * percent / 100.0 + SERVO_MIN_DUTY

out = pwm.PWM(pwm_id, freq=SERVO_FREQ, duty=percent_to_duty(0), enable=True)

while not app.need_exit():
    for i in list(range(0, 101, 2)) + list(range(100, -1, -2)):
        if app.need_exit():
            break
        out.duty(percent_to_duty(i))
        time.sleep_ms(40)
