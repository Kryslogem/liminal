# LIMINAL — Đóng gói & chơi cùng bạn bè

## Đóng gói

```powershell
npm install
npm run build
```

Lệnh build tạo ra 2 file trong thư mục `dist/`:

| File | Dùng để |
|---|---|
| `dist/index.html` | **Toàn bộ game trong 1 file** (~630 KB). Mở trực tiếp bằng Chrome/Edge để chơi một mình, không cần mạng. |
| `dist/liminal-server.cjs` | **Máy chủ chơi nhiều người trong 1 file** — đã nhúng sẵn game bên trong. Chỉ cần Node.js 18+ để chạy, không cần `npm install`. |

Chỉ **một người (chủ phòng)** cần chạy máy chủ. Bạn bè chỉ cần mở trình duyệt.

### Bản .exe cho Windows (không cần cài Node.js)

```powershell
npm run build:exe
```

Tạo ra `dist/Liminal-Server.exe` (~90 MB, đã chứa sẵn Node.js + máy chủ + game). Gửi file này cho bất kỳ ai
muốn làm chủ phòng: **nhấp đúp** là máy chủ chạy, cửa sổ đen hiện địa chỉ để gửi bạn bè, và trò chơi tự mở
trong trình duyệt. Đóng cửa sổ đen = tắt phòng chơi.

Lần đầu mở, Windows có thể hiện **"Windows protected your PC"** (vì file chưa được ký số) →
bấm **More info** → **Run anyway**. Sau đó cho phép tường lửa ở mạng **Private**.

---

## Cách 1 — Chơi trong mạng nội bộ (cùng Wi-Fi / LAN)

Trên máy chủ phòng (cần cài [Node.js](https://nodejs.org) 18 trở lên):

```powershell
node dist/liminal-server.cjs
```

Máy chủ sẽ in ra địa chỉ, ví dụ:

```
Trên máy này:        http://localhost:3000
Trong mạng nội bộ:   http://192.168.1.65:3000
```

- Bạn bè cùng mạng mở `http://192.168.1.65:3000` (địa chỉ của bạn sẽ khác).
- Lần đầu chạy, Windows hỏi cho phép Node.js qua tường lửa → chọn **Allow** cho mạng **Private**.
- Mọi người nhập **tên** và **cùng một mã phòng** → bấm **KẾT NỐI** → chọn **SINH TỒN**.
- Đổi cổng: `$env:PORT=8080; node dist/liminal-server.cjs`

## Cách 2 — Chơi qua Internet ngay từ máy bạn (nhanh, miễn phí)

Chạy máy chủ như Cách 1, rồi mở một đường hầm công khai bằng **Cloudflare Tunnel** (không cần tài khoản):

```powershell
winget install --id Cloudflare.cloudflared
```

```powershell
cloudflared tunnel --url http://localhost:3000
```

Nó in ra một địa chỉ dạng `https://ten-ngau-nhien.trycloudflare.com` → gửi cho bạn bè ở bất kỳ đâu.
Địa chỉ này chỉ sống khi máy bạn và lệnh trên còn chạy; mỗi lần chạy lại sẽ ra địa chỉ mới.

## Cách 3 — Đưa lên máy chủ thật (chạy 24/7)

Máy chủ cần giữ kết nối WebSocket lâu dài và nhớ trạng thái phòng trong bộ nhớ, nên hãy dùng
dịch vụ chạy **một tiến trình Node liên tục**: Render, Railway, Fly.io… (không dùng hosting tĩnh
như GitHub Pages / Netlify vì chúng không chạy được máy chủ phòng chơi).

**Render.com (có gói miễn phí):**

1. Tạo một repo **trống** trên GitHub (github.com → **New repository**, không tick thêm README).
   Rồi đưa code lên (thư mục dự án đã là một kho git sẵn):
   ```powershell
   git remote add origin https://github.com/<tên-bạn>/liminal.git
   ```
   ```powershell
   git push -u origin main
   ```
   Lần đầu push, Windows sẽ mở cửa sổ đăng nhập GitHub.
2. Vào [dashboard.render.com](https://dashboard.render.com) → **New** → **Blueprint** → kết nối GitHub → chọn repo `liminal`. File `render.yaml` đã cấu hình sẵn:
   - Build: `npm install && npm run build`
   - Start: `npm start`
3. Sau vài phút bạn có địa chỉ `https://liminal-xxxx.onrender.com` → gửi cho bạn bè.

Gói miễn phí của Render sẽ "ngủ" sau ~15 phút không ai vào; lần mở tiếp theo mất khoảng 30–60 giây để thức dậy.

---

## Mở file `index.html` rồi kết nối máy chủ

Nếu mở `dist/index.html` trực tiếp (không qua máy chủ), menu sẽ hiện thêm ô **Máy chủ** —
nhập `192.168.1.65:3000` (LAN) hoặc `https://...trycloudflare.com` / `https://...onrender.com`.

## Cách chơi nhiều người hoạt động

- Người vào phòng đầu tiên là **chủ phòng (★)**: trình duyệt của họ điều khiển luật, quái vật, nước dâng;
  máy chủ chỉ chuyển tiếp cho mọi người. Chủ phòng thoát → người tiếp theo tự động làm chủ phòng.
- Mọi người cùng nghe một luật, cùng một con quái vật (nó giữ khoảng cách với cả nhóm).
- Mỗi người tự chịu trách nhiệm luật của mình. Bị bắt → thành **hồn ma** mờ (F để bay xem đồng đội),
  rồi **hồi sinh cạnh một đồng đội** ở vòng tiếp theo.
- Khi đang kết nối, mở menu (Esc) **không** tạm dừng game (vì người khác vẫn đang chơi).
- Tối đa 12 người một phòng.

## Phát triển

```powershell
npm run dev      # game ở http://localhost:5173 (tự tải lại khi sửa code)
npm run server   # máy chủ phòng chơi ở cổng 3000 (dev tự chuyển /ws sang đây)
```
