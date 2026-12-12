# Shittim Chest — Blue Archive Skin & Arona Companion for Google Antigravity

ชุดปรับแต่ง **Google Antigravity Desktop** ธีม **Blue Archive — Shittim Chest** สำหรับ Origami Sensei (สร้างด้วย **Rust Daemon** + Lazy JS UI Engine + **Official Antigravity Sidecar Plugin**) โดย **ไม่แก้ไฟล์ `app.asar`** และถอนการติดตั้งคืนค่าเดิมได้ 100%

## ฟีเจอร์หลัก
- **Blue Archive Shittim Chest Theme (Daylight & Night):** ธีมห้องเรียน Shittim Chest สีฟ้าสดใส และโหมด Starlight กลางคืน พร้อมกระจกใสและปุ่มทรงเอียงสไตล์ในเกม
- **Static + Animated Wallpapers:** รองรับภาพนิ่ง (`.png/.jpg/.webp`), วิดีโอเคลื่อนไหววนลูป (`.mp4/.webm`) สตรีมผ่าน Rust Local HTTP Server (`Range 206`), และ Live Interactive Canvas (คลื่นน้ำ Shittim / ละอองดาว Schale) พร้อมหน้า **Shittim Studio** อัปโหลดไฟล์สดในแอป
- **Shittim Chest Boot Intro:** ฉากเปิดแอปพร้อม Halo สแกน, ชื่อ Sensei (`Lv.99 | Origami Sensei`), น้องอโรนาต้อนรับ และเสียง Web Audio UI
- **Blue Archive Campaign Model Picker:** หน้าเลือกโมเดล Gemini ทรงการ์ดเอียงแบบหน้า Campaign ในเกม (2 การ์ดเรือธง + 4 การ์ดกลาง + การ์ดเสริม) พร้อมตัวเลือก `Thinking Level` (`Low / Medium / High`) และปุ่ม `Native Menu`
- **Arona Companion 2 โหมดสลับอัตโนมัติ (Overlay ↔ Official Sidecar):**
  - เมื่อ **ปิด** แผง Sidecar ด้านขวา → **Arona Overlay** จะแสดงอยู่ด้านขวามือ ลูบหัว ป้อนพุดดิ้ง เปลี่ยนสีหน้า ขยับตามสถานะการทำงานของ Gemini และพับเป็นไอคอนวงกลมได้
  - เมื่อ **เปิด** แผง **Shittim Chest (Arona) Official Sidecar** ด้านขวา → **Arona Overlay จะซ่อนตัวอัตโนมัติทันที** เพื่อไม่ให้ซ้อนทับกัน และแชร์คะแนน Bond ร่วมกันผ่าน Rust Daemon!

## วิธีติดตั้งและใช้งาน
1. ดับเบิลคลิก **`INSTALL.bat`** (จะคอมไพล์ Rust release binaries, สร้าง payload, สตาร์ต `shittim-daemon.exe`, และติดตั้ง Official Sidecar Plugin ลง `%USERPROFILE%\.gemini\config\plugins\shittim-chest` ให้อัตโนมัติ)
2. เปิดหรือรีโหลด Google Antigravity Desktop
3. กดปุ่ม **`Shittim Studio`** ในแถบด้านซ้ายเพื่อเปลี่ยนธีม/อัปโหลดวอลเปเปอร์ภาพนิ่งหรือวิดีโอเคลื่อนไหว
4. ถอนการติดตั้งสะอาด 100% ได้ทุกเมื่อด้วยการดับเบิลคลิก **`UNINSTALL.bat`**

## คำสั่ง CLI (Rust)
```powershell
.\target\release\shittim-skin.exe build
.\target\release\shittim-skin.exe install
.\target\release\shittim-skin.exe status
.\target\release\shittim-skin.exe restart
.\target\release\shittim-skin.exe uninstall
```
