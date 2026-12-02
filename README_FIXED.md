# Mithi E-Commerce - FIXED VERSION

## ✅ What Was Fixed

1. **Added CORS headers** to all PHP backend files (login.php, product_listing.php, shopping_cart.php, mithi.php)
2. **Updated Vite proxy** to point to `http://localhost:8000` (PHP built-in server)
3. **Created startup scripts** for easy launch
4. **Added test.php** for backend verification

---

## 🚀 HOW TO RUN (3 Simple Steps)

### Step 1: Start Backend Server
```bash
cd C:\NewMithi\mithi-app\backend-php
php -S localhost:8000
```
**Keep this terminal OPEN**

### Step 2: Start Frontend (New Terminal)
```bash
cd C:\NewMithi\mithi-app
npm run dev
```

### Step 3: Open Browser
```
http://localhost:5173
```

---

## ✅ Verify Backend is Working

Open a NEW terminal and run:
```bash
curl http://localhost:8000/test.php
```

**Expected output:**
```json
{"status":"OK","message":"Backend is working!","php_version":"8.2.12",...}
```

If you see HTML error → Backend didn't start correctly. Go back to Step 1.

---

## 🔧 Alternative: One-Click Startup

**Double-click:** `start-servers.bat`

This starts both servers automatically.

---

## 🛠️ Troubleshooting

### Error: "Port 8000 already in use"
```bash
taskkill /f /im php.exe
# Wait 5 seconds
cd C:\NewMithi\mithi-app\backend-php
php -S localhost:8000
```

### Error: "npm run dev fails"
```bash
cd C:\NewMithi\mithi-app
npm install
npm run dev
```

### Error: "Database connection failed"
Start MySQL:
- **XAMPP:** Open Control Panel → Start MySQL
- **Command line:** `C:\xampp\mysql\bin\mysqld.exe`

### Error: Still shows HTTP 404/502
1. Check backend terminal shows: `Development Server started`
2. Test: `curl http://localhost:8000/test.php`
3. If that works, restart frontend: `npm run dev`

---

## 📂 What's Running

| Service | URL | Purpose |
|---------|-----|---------|
| **Backend (PHP)** | http://localhost:8000 | Serves login.php, product_listing.php, etc. |
| **Frontend (React)** | http://localhost:5173 | Vite dev server with HMR |
| **Proxy** | /backend-php/* | Vite forwards to port 8000 |

---

## 🔍 Debug Checklist

Before asking for help, verify:

- [ ] Backend terminal shows "PHP 8.2.12 Development Server started"
- [ ] `curl http://localhost:8000/test.php` returns JSON
- [ ] Frontend terminal shows "Local: http://localhost:5173"
- [ ] Browser console (F12) has no CORS errors
- [ ] MySQL is running (if using database features)

---

## 📝 Files Changed

**Backend (added CORS headers):**
- `backend-php/login.php`
- `backend-php/mithi.php`
- `backend-php/product_listing.php`
- `backend-php/shopping_cart.php`
- `backend-php/test.php` (new file for testing)

**Frontend (unchanged):**
- All React components work as-is
- `vite.config.js` proxies to port 8000

**New files:**
- `start-servers.bat` - One-click startup
- `START_HERE.txt` - Quick start guide
- `README_FIXED.md` - This file

---

## 🎯 Next Steps

1. **Test Login:** Try signing up at http://localhost:5173
2. **Check Products:** HomePage should load product grid
3. **Test Cart:** Add items and view cart
4. **Database:** Import `config/e-commerce.sql` if needed

---

## 💡 Production Deployment

For production, use Apache/Nginx:

1. Build frontend: `npm run build`
2. Copy `dist/` to web server
3. Point Apache to serve both `dist/` and `backend-php/`
4. Update CORS headers to allow your domain

---

**Need help?** Check `START_HERE.txt` for detailed troubleshooting.
