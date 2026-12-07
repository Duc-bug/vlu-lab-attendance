# VLU Lab Attendance System

Hệ thống website quản lý hoạt động trực và điểm danh ra/vào (Check-in / Check-out) phòng LAB Khoa Công nghệ Thông tin – Trường Đại học Văn Lang bằng Barcode (Code 128) và QR Code.

- **Production (Vercel HTTPS):** https://vlu-lab-attendance.vercel.app
- **Cơ sở dữ liệu Production:** Neon Serverless PostgreSQL

## 1. Công nghệ sử dụng

- **Frontend & Backend:** Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS 3
- **ORM & Cơ sở dữ liệu:** Prisma ORM 5, PostgreSQL 16 (Neon Serverless PostgreSQL trên Production / Docker PostgreSQL 16 cục bộ)
- **Nhận diện & Bảo mật mã:** `jsbarcode`, `html5-qrcode`, `qrcode.react`, chữ ký HMAC-SHA256, định vị GPS Haversine (300m)
- **Báo cáo & Email:** SheetJS (`xlsx`), `pdf-parse`, Brevo HTTP API v3

## 2. Yêu cầu cài đặt (chạy cục bộ)

- **Node.js 18+** (kèm `npm`)
- **Git**
- **Neon PostgreSQL** (dùng trực tiếp chuỗi kết nối `DATABASE_URL`) hoặc **Docker Desktop** chạy PostgreSQL 16 cục bộ

---

## 3. Hướng dẫn chạy trên máy cá nhân

### Bước 1: Clone mã nguồn
```bash
git clone https://github.com/Duc-bug/vlu-lab-attendance.git
cd vlu-lab-attendance
```

### Bước 2: Chuẩn bị Database PostgreSQL
Bạn có thể dùng trực tiếp **Neon PostgreSQL** (chỉ cần dán `DATABASE_URL` vào `.env`) hoặc khởi chạy PostgreSQL 16 bằng Docker:
```bash
docker run -d --name vlu-lab-postgres -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=vlu_lab_db -p 5432:5432 -v vlu_lab_pgdata:/var/lib/postgresql/data postgres:16
```

### Bước 3: Cấu hình biến môi trường `.env`
Sao chép `.env.example` thành `.env` và điền thông tin kết nối:
```env
DATABASE_URL="postgresql://user:password@ep-xxx.aws.neon.tech/neondb?sslmode=require"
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

---

## 4. Triển khai Production trên Vercel + Neon PostgreSQL

1. Kết nối kho mã nguồn GitHub (`Duc-bug/vlu-lab-attendance`) với **Vercel**.
2. Cấu hình **Build Command**: `npx prisma generate && next build`.
3. Khai báo các biến môi trường trong **Vercel → Settings → Environment Variables**:
   - `DATABASE_URL` (chuỗi kết nối Neon PostgreSQL có `sslmode=require`)
   - `JWT_SECRET`
   - `QR_JWT_SECRET`
   - `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` *(tùy chọn, dùng để gửi thẻ QR qua email)*
4. Mỗi lần push lên nhánh `main`, Vercel sẽ tự động build và deploy lại.

---

## 5. Các lệnh Prisma & Build thường dùng

```bash
npx prisma generate   # Sinh lại Prisma Client sau khi sửa prisma/schema.prisma
npx prisma db push    # Đồng bộ cấu trúc bảng từ schema.prisma vào PostgreSQL
npm run prisma:seed   # Nạp lại dữ liệu mẫu ban đầu
npm run build         # Kiểm tra biên dịch production
```

## 6. Quy ước làm việc nhóm
- **Không commit tệp `.env`** (đã được chặn trong `.gitignore` để bảo vệ khóa API và chuỗi kết nối Neon).
- Không dùng `git push --force` lên nhánh `main`.
- Khi sửa tệp `prisma/schema.prisma`, cần chạy lại `npx prisma generate` và `npx prisma db push`.
