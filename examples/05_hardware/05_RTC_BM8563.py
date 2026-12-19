# นาฬิกา RTC BM8563: อ่านเวลาจากชิป, บันทึกเวลาระบบลงชิป (systohc) และตั้งเวลาระบบจากชิป (hctosys)
from maix import ext_dev, display, image, app, time, err

BM8563_I2C_BUS = 4  # บัส I2C ที่ต่อกับชิป BM8563 บนบอร์ด

# ถ้าชิปต่อกับขาอื่น ต้องตั้ง pinmap ให้เป็น I2C ก่อน เช่น
# from maix import pinmap
# err.check_raise(pinmap.set_pin_function("PIN_NAME", "I2Cx_SCL"), "set SCL failed")
# err.check_raise(pinmap.set_pin_function("PIN_NAME", "I2Cx_SDA"), "set SDA failed")

rtc = ext_dev.bm8563.BM8563(BM8563_I2C_BUS)

# เลือกอย่างใดอย่างหนึ่ง:
# rtc.systohc()   # บันทึกเวลาระบบ (ที่ซิงก์จากเน็ตแล้ว) ลงชิป RTC
# rtc.hctosys()   # ตั้งเวลาระบบจากชิป RTC (ใช้ตอนเปิดเครื่องแล้วไม่มีเน็ต)

disp = display.Display()
while not app.need_exit():
    y, mo, d, h, mi, s = rtc.datetime()[:6]
    text = f"{y:04d}-{mo:02d}-{d:02d} {h:02d}:{mi:02d}:{s:02d}"
    print("RTC:", text)
    img = image.Image(disp.width(), disp.height())
    img.draw_string(10, 10, "BM8563 RTC (UTC)", image.COLOR_YELLOW, scale=1.5)
    img.draw_string(10, 60, text, image.COLOR_WHITE, scale=2.5)
    disp.show(img)
    time.sleep(1)
