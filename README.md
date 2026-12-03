# VLU Lab Attendance System (Group 5)

Hệ thống website quản lý lịch trực và điểm danh ra/vào (Check-in / Check-out) phòng LAB Khoa Công nghệ Thông tin – Trường Đại học Văn Lang bằng Barcode (Code 128) và QR Code.

## 1. Công nghệ sử dụng

- **Frontend & Backend:** Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS 3
- **ORM & Cơ sở dữ liệu:** Prisma ORM 5, PostgreSQL 16
- **Nhận diện & Bảo mật mã:** `jsbarcode`, `html5-qrcode`, `qrcode.react`, chữ ký HMAC-SHA256

## 2. Yêu cầu cài đặt

- **Node.js 18+** (kèm `npm`)
- **Git**
- **Docker Desktop** (khuyên dùng trên máy cá nhân để chạy PostgreSQL 16 đồng bộ 100% với FITLAB) hoặc **PostgreSQL 16** cài trực tiếp

---

## 3. Hướng dẫn chạy trên máy cá nhân (Windows / macOS) với Docker

Cách này tạo database PostgreSQL 16 trên máy cá nhân dùng đúng user `coder` và database `fitlab_db` giống hệt trên FITLAB, nên code chạy được ở máy cá nhân sẽ chạy được trên FITLAB mà không phải sửa cấu hình.

### Bước 1: Clone nhánh `fitlab`
```bash
git clone -b fitlab --single-branch https://github.com/DrNearl/Group5.git
cd Group5
```

### Bước 2: Khởi chạy Database PostgreSQL 16 bằng Docker
Mở **Docker Desktop** (đợi trạng thái *Running*), sau đó chạy lệnh sau (chỉ cần chạy **1 lần đầu** để tạo container):
```bash
docker run -d --name fitlab-postgres ^
  -e POSTGRES_USER=coder ^
  -e POSTGRES_DB=fitlab_db ^
  -e POSTGRES_HOST_AUTH_METHOD=trust ^
  -p 5432:5432 ^
  -v fitlab_pgdata:/var/lib/postgresql/data ^
  postgres:16
```
*(Trên PowerShell hoặc macOS/Linux, chạy trên 1 dòng:)*
```bash
docker run -d --name fitlab-postgres -e POSTGRES_USER=coder -e POSTGRES_DB=fitlab_db -e POSTGRES_HOST_AUTH_METHOD=trust -p 5432:5432 -v fitlab_pgdata:/var/lib/postgresql/data postgres:16
```

### Bước 3: Cấu hình biến môi trường `.env`
Tạo tệp `.env` từ tệp mẫu (chú ý trên máy cá nhân **bỏ dòng `BASE_PATH="/absproxy/3000"`** để chạy ở `http://localhost:3000`):
```env
DATABASE_URL="postgresql://coder@localhost:5432/fitlab_db?schema=public"
JWT_SECRET="vlu-lab-barcode-secret-key-2026-super-secure"
QR_JWT_SECRET="vlu-lab-qr-secret-2026-vanlang"
NODE_ENV="development"
BREVO_API_KEY=""
BREVO_SENDER_EMAIL=""
```

### Bước 4: Cài thư viện, khởi tạo bảng CSDL và chạy web
```bash
npm install
npx prisma generate
npx prisma db push
npm run prisma:seed
npm run dev
```
Truy cập trình duyệt tại: `http://localhost:3000`

### Chạy lại ở các lần sau
```bash
docker start fitlab-postgres
npm run dev
```

---

## 4. Hướng dẫn chạy trên FITLAB Cloud

```bash
cd ~
git clone -b fitlab --single-branch https://github.com/DrNearl/Group5.git
cd ~/Group5

# Bật PostgreSQL (bỏ qua nếu đã chạy sẵn)
/usr/lib/postgresql/16/bin/pg_ctl -D /home/coder/.pgdata -l /home/coder/pg.log -o "-p 5432 -k /tmp" start

# Cài thư viện, nạp .env, Prisma và dữ liệu mẫu
npm install
npm run setup:fitlab

# Chạy server phát triển
npm run dev
```

*(Các lần sau mở lại FITLAB chỉ cần `cd ~/Group5` và chạy `npm run dev`.)*

---

## 5. Các lệnh Prisma & Build thường dùng

```bash
npx prisma generate   # Sinh lại Prisma Client sau khi sửa prisma/schema.prisma
npx prisma db push    # Đồng bộ cấu trúc bảng từ schema.prisma vào PostgreSQL
npm run prisma:seed   # Nạp lại dữ liệu mẫu ban đầu
npm run build         # Kiểm tra biên dịch production
```

---

## 6. Quy trình Git & Commit cho nhóm

### Cập nhật và đẩy code sau khi chỉnh sửa
```bash
# 1. Kéo code mới nhất về trước để tránh xung đột (conflict)
git pull origin fitlab

# 2. Kiểm tra danh sách tệp đã thay đổi
git status

# 3. Đưa tệp vào vùng chờ và commit kèm mô tả ngắn gọn
git add .
git commit -m "mo ta ngan gon noi dung vua sua"

# 4. Đẩy lên nhánh fitlab
git push origin fitlab
```

### Quy ước làm việc nhóm
- **Không commit tệp `.env`** (đã được chặn trong `.gitignore` để không lộ khóa API/mật khẩu).
- Khi làm tính năng lớn hoặc sửa cấu hình lõi, nên tạo nhánh riêng (`git checkout -b ten-tinh-nang`), kiểm tra chạy ổn định bằng `npm run dev` rồi mới gộp vào `fitlab`.
- Không dùng `git push --force` lên nhánh chung `fitlab` và `main`.
- Khi sửa tệp `prisma/schema.prisma`, cần báo cả nhóm chạy lại `npx prisma generate` và `npx prisma db push` sau khi `git pull`.
