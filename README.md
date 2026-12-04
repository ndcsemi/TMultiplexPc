# TMultiplex PC – by nDcSemi

Dùng nhiều tài khoản **Telegram Desktop** trên một máy tính.
Mỗi tài khoản là một cửa sổ Telegram Desktop chạy với thư mục dữ liệu riêng (`-workdir`),
nên không bị đăng xuất lẫn nhau. Không cần quyền Admin.

## Yêu cầu
- Windows 10/11, đã cài **Telegram Desktop** (bản tải từ desktop.telegram.org; bản Microsoft Store không hỗ trợ)

## Chạy thử / Build
```
npm install
npm start
npm run build   → dist\TMultiplex-PC-Setup.exe
```

## Dữ liệu
- `%APPDATA%\TMultiplexPC\accounts\<mã>` – dữ liệu Telegram của từng tài khoản
- `%APPDATA%\TMultiplex PC\accounts.json` – danh sách tài khoản
- `%APPDATA%\TMultiplex PC\avatars` – ảnh đại diện tự chọn
