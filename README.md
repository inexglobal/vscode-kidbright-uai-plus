# Kidbright uAI Plus for VS Code

ใช้ VS Code แทน MaixVision IDE สำหรับเขียนและรันโค้ด Python บนบอร์ด Kidbright uAI Plus (และกล้องตระกูล MaixCAM / MaixCAM Pro / MaixCAM2)
(ใช้โปรโตคอลเดียวกับ MaixVision 1.2.3 จึงไม่ต้องติดตั้งอะไรเพิ่มบนตัวกล้อง)

## ติดตั้ง
1. เปิด VS Code ไปที่แถบ Extensions (Ctrl+Shift+X)
2. กดปุ่ม `...` มุมขวาบน แล้วเลือก **Install from VSIX...**
3. เลือกไฟล์ `kidbright-uai-plus-0.1.11.vsix` แล้วกด Reload ถ้า VS Code ถาม

หรือใช้คำสั่ง: `code --install-extension kidbright-uai-plus-0.1.3.vsix`

## เริ่มใช้งาน
1. ต่อคอมพิวเตอร์กับบอร์ด Kidbright uAI Plus ให้อยู่ในวงแลน/Wi-Fi เดียวกัน (หรือเสียบ USB ซึ่งจะได้ IP `10.131.x.1` ประมาณนี้)
2. คลิกไอคอนกล้อง **Kidbright uAI Plus** บนแถบซ้าย รายชื่ออุปกรณ์จะขึ้นเองภายในไม่กี่วินาที
3. คลิกชื่ออุปกรณ์เพื่อเชื่อมต่อ ถ้าไม่เจอให้กดปุ่ม `+` แล้วพิมพ์ IP (ดูได้ที่ Settings > Device Info บนกล้อง)
4. เปิดไฟล์ `.py` แล้วกดปุ่ม ▶ มุมขวาบนของ editor หรือกด **F5** เพื่อรันไฟล์นั้น ถ้าเป็นโปรเจกต์หลายไฟล์ (มี `main.py` และเรียกใช้ไลบรารีในโฟลเดอร์) ให้กดปุ่ม **Run Project** (ไอคอน ▶▶ ข้างกัน, ปุ่มบนแถบสถานะด้านล่าง หรือกด **F6**) ระบบจะหาโฟลเดอร์ที่มี `main.py` ใกล้ไฟล์ที่เปิดอยู่ให้เอง
5. ดู log ได้ที่แผง **Output > Kidbright uAI Plus** และภาพจากกล้องจะขึ้นในแท็บ **Kidbright uAI Plus Preview** ด้านข้าง
6. กด ■ หรือ **Shift+F5** เพื่อหยุดโปรแกรม

## คำสั่งทั้งหมด (Ctrl+Shift+P แล้วพิมพ์ "uAI")
| คำสั่ง | ทำอะไร |
|---|---|
| Open / Run from PC... | เปิดหรือรันไฟล์ .py และโฟลเดอร์โปรเจกต์ที่อยู่ที่ไหนก็ได้ในเครื่อง (ปุ่ม 📂 บนแถบ Devices) มีรายการที่ใช้ล่าสุดให้กดซ้ำได้ |
| Run File on Board | ส่งโค้ดในไฟล์ที่เปิดอยู่ไปรันบนกล้อง (F5) |
| Run Project on Board | แพ็กโฟลเดอร์ที่มี `main.py` เป็น zip แล้วรันทั้งโปรเจกต์ (F6, ปุ่มบน editor/แถบสถานะ/Preview หรือคลิกขวาที่โฟลเดอร์ใน Explorer) |
| Stop | หยุดโปรแกรม (Shift+F5) |
| Show Image Preview | เปิดหน้าต่างภาพสด เลือก JPEG/PNG ปรับคุณภาพภาพ และกด 📷 Save เพื่อบันทึกภาพจากบอร์ดเป็นไฟล์ได้ |
| Open SSH Terminal | เปิดเทอร์มินัล `ssh root@<ip>` (รหัสผ่าน `root`, MaixCAM2 ใช้ `sipeed`) |
| Upload Current File to Device | อัปโหลดไฟล์ด้วย `scp` ไปที่ `/root/` |
| Install Project as App on Board | แพ็กโปรเจกต์เป็นแอปแล้วติดตั้งลงบอร์ด (ดูหัวข้อด้านล่าง) |
| Install App Package (.zip) | ติดตั้งไฟล์แอป .zip ที่แพ็กไว้แล้วลงบอร์ด |
| Open Example... | เลือกตัวอย่างโค้ดจากรายการ (หรือใช้แถบ Examples ด้านซ้าย) |
| Enable maix IntelliSense | ให้ VS Code เติมโค้ดและเช็กชนิดของโมดูล `maix` ได้ |

## ติดตั้งโปรเจกต์เป็นแอปบนบอร์ด
ทำให้โปรแกรมของคุณขึ้นเป็นไอคอนในเมนูแอปบนจอบอร์ด เปิดใช้ได้โดยไม่ต้องต่อคอมพิวเตอร์
1. โฟลเดอร์โปรเจกต์ต้องมี `main.py` เป็นไฟล์เริ่มต้น
2. คลิกขวาที่โฟลเดอร์ใน Explorer แล้วเลือก **Install Project as App on Board** (หรือกดปุ่ม 📦 บนแถบ Devices หรือสั่งจาก Ctrl+Shift+P)
3. ครั้งแรกจะถามข้อมูลแอปทีละช่อง: App ID (a-z, 0-9, _ ขึ้นต้นด้วยตัวอักษร), ชื่อแอป, เวอร์ชัน (x.y.z), ผู้สร้าง, คำอธิบาย และไอคอน (.png แนะนำ 128×128)
4. extension จะสร้าง `app.yaml` ในโฟลเดอร์ แพ็กไฟล์ทั้งหมดเป็น `dist/maix-<id>-v<เวอร์ชัน>.zip` แล้วส่งไปติดตั้งบนบอร์ด พร้อมแถบแสดงความคืบหน้า
5. ครั้งต่อไปจะใช้ข้อมูลใน `app.yaml` เดิมได้เลย หรือเลือกแก้ข้อมูลก่อนก็ได้ (เช่น เพิ่มเวอร์ชัน)

ไฟล์ในโฟลเดอร์ `dist`, `__pycache__`, `.git`, `.vscode` ฯลฯ จะไม่ถูกแพ็ก (ตั้งค่าได้ที่ `kidbright.projectExcludes`) รูปแบบ `app.yaml` และ zip ตรงกับที่ MaixVision ใช้

## ตัวอย่างโค้ด (Examples)
แถบ **Examples** ใต้รายชื่ออุปกรณ์ มีตัวอย่าง 23 ตัว (สำหรับ KidBright uAI Plus ซึ่งใช้ฐาน MaixCAM Pro อ้างอิงจากตัวอย่างทางการของ MaixPy) แบ่งหมวด Basic, Camera, Vision, AI, Hardware และ Communication (ส่งข้อความระหว่างบอร์ดด้วย UDP, TCP, MQTT)
- คลิกชื่อตัวอย่างเพื่อเปิดเป็นไฟล์ใหม่ (แก้ได้เลย ไม่กระทบต้นฉบับ) แล้วกด F5 เพื่อรัน
- ปุ่ม ▶ ข้างชื่อ รันบนบอร์ดทันทีโดยไม่ต้องเปิด
- ปุ่ม 💾 บันทึกตัวอย่างเป็นไฟล์ของคุณ

**ตัวอย่าง Communication** ใช้เป็นคู่ รันคนละบอร์ดในวงแลนเดียวกัน
- UDP Sender + UDP Receiver: ส่งแบบ broadcast ไม่ต้องรู้ IP ปลายทาง (พอร์ต 5005)
- TCP Server + TCP Client: Server แสดง IP ของตัวเองบนจอ ให้นำไปใส่ `SERVER_IP` ในฝั่ง Client (พอร์ต 6000)
- MQTT Publish + MQTT Subscribe: ใช้ broker สาธารณะ `test.mosquitto.org` (บอร์ดต้องออกอินเทอร์เน็ตได้) ควรเปลี่ยน `TOPIC` เป็นชื่อเฉพาะของห้อง หรือเปลี่ยน `BROKER` เป็น IP ของ Mosquitto ในวงแลน ใช้ไลบรารี `paho-mqtt` ที่มากับระบบของบอร์ด ถ้าเป็นระบบรุ่นเก่าให้ SSH เข้าบอร์ดแล้วสั่ง `pip install paho-mqtt`

**โปรเจกต์ตัวอย่าง UDP Group** (ไอคอนรูปโปรเจกต์ในหมวด Communication) เป็นโปรเจกต์หลายไฟล์ที่เรียกใช้ไลบรารี `lib/kbnet.py`
- ตั้งเลข `GROUP` (0-255) บอร์ดที่เลขกลุ่มตรงกันเท่านั้นจึงรับข้อมูลกัน
- ส่งและรับข้อมูลตามชื่อ topic เช่น `net.send("temp", 25.4)` และ `net.on("temp", ฟังก์ชัน)`
- คลิกชื่อโปรเจกต์เพื่อคัดลอกทั้งโฟลเดอร์มาไว้ในเครื่องแล้วแก้ไขต่อ ปุ่ม ▶ จะรันทั้งโปรเจกต์บนบอร์ดทันที
- ถ้าวางโฟลเดอร์ที่มี `main.py` ไว้ในโฟลเดอร์ตัวอย่างของคุณเอง ก็จะขึ้นเป็นโปรเจกต์ตัวอย่างแบบนี้เช่นกัน

**เพิ่มตัวอย่างเอง** กดปุ่ม 📁+ บนหัวแถบ Examples แล้วเลือกโฟลเดอร์ของคุณ (หรือตั้งค่า `kidbright.examplesFolders`)
- โฟลเดอร์ย่อย = หมวดหมู่, ไฟล์ `.py` = ตัวอย่าง
- คอมเมนต์ `#` บรรทัดแรกในไฟล์ = คำอธิบายที่โชว์ข้างชื่อ
- ตั้งชื่อนำหน้าด้วยตัวเลข เช่น `01_hello.py` เพื่อจัดลำดับ (ตัวเลขจะไม่โชว์)
- ถ้าจะใส่ตัวอย่างติดไปกับ extension เลย ให้วางไฟล์ในโฟลเดอร์ `examples/` ของซอร์สแล้ว build ใหม่

## ตั้งค่า (Settings > ค้นหา "kidbright")
- `kidbright.mdnsPrefix` ชื่อนำหน้าของชื่อเครื่องที่ใช้ค้นหา (ค่าเริ่มต้น `kidbright` จะเจอบอร์ดชื่อ `kidbright-xxxx.local`) ถ้าอยากให้เจอกล้อง MaixCAM ด้วย ใส่ `kidbright,maixcam`
- `kidbright.imageFormat` `jpeg` / `png` / `off`
- `kidbright.imageQuality` 1-100
- `kidbright.autoShowPreview` เปิดภาพสดอัตโนมัติเมื่อรัน
- `kidbright.sshUser`, `kidbright.uploadDir`, `kidbright.projectExcludes`

## ทิป
- IntelliSense ของโมดูล `maix`: extension แถมไฟล์ stub ของ MaixPy 4.12.5 มาให้แล้ว เมื่อเปิดไฟล์ที่ `import maix` จะมีปุ่มถามให้เปิด หรือสั่ง **Kidbright uAI Plus: Enable maix IntelliSense** เอง (ต้องมี Python extension ของ Microsoft) ไม่ต้อง `pip install MaixPy` ซึ่งบน Windows ติดตั้งไม่ได้อยู่แล้ว
- ปิด MaixVision ก่อนใช้ เพราะกล้องรับการเชื่อมต่อควบคุมทีละโปรแกรม
- Windows Firewall อาจถามสิทธิ์ให้ VS Code ใช้เครือข่ายตอนค้นหาอุปกรณ์ครั้งแรก ให้กด Allow ไม่งั้นจะต้องใส่ IP เอง

## ข้อจำกัดของเวอร์ชันนี้
- ยังไม่มีตัวจัดการไฟล์บนกล้องแบบกราฟิก (ใช้ SSH/scp แทน หรือใช้ Remote-SSH ของ VS Code เปิดโฟลเดอร์บนกล้องได้)
- ยังไม่มีปุ่มอัปเดต runtime และแพ็กแอป
- ถ้า Sipeed เปลี่ยนโปรโตคอลในเวอร์ชันใหม่ อาจต้องอัปเดต extension

## สำหรับนักพัฒนา
```
npm install
npm run typecheck
npm run package   # ได้ไฟล์ .vsix
```
โปรโตคอลอยู่ใน `src/protocol.ts` (เฟรม `AC BE CB CA` + ความยาว + version + command + data + checksum)
