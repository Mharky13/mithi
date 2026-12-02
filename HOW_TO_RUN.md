# Mithi E-Commerce - How to Run

## Prerequisites

1. **PHP 8.0+** with MySQL extension
2. **MySQL/MariaDB** running on localhost:3306
3. **Node.js 18+** and npm
4. **Apache** (or any PHP web server) running on port 80

## Database Setup

1. Import the database schema:
   ```bash
   mysql -u root -p < C:\NewMithi\mithi-app\config\e-commerce.sql
   ```

2. Verify the database exists:
   ```bash
   mysql -u root -p -e "USE mithi_db; SHOW TABLES;"
   ```

3. Configure database credentials (if needed):
   - Edit `C:\NewMithi\mithi-app\backend-php\database.php`
   - Or set environment variables:
     ```bash
     set DB_HOST=127.0.0.1
     set DB_PORT=3306
     set DB_NAME=mithi_db
     set DB_USER=root
     set DB_PASSWORD=
     ```

## Backend Setup (PHP on Apache)

**Option 1: Using XAMPP/WAMP**
1. Place `C:\NewMithi\mithi-app\backend-php\` in Apache's document root
2. Access at: `http://localhost/NewMithi/mithi-app/backend-php/`
3. Test: `http://localhost/NewMithi/mithi-app/backend-php/product_listing.php`

**Option 2: Using PHP's Built-in Server** (for dev only)
```bash
cd C:\NewMithi\mithi-app\backend-php
php -S localhost:8000
```
Then update `vite.config.js` proxy target to `http://localhost:8000`.

## Frontend Setup (React on Vite)

1. Install dependencies:
   ```bash
   cd C:\NewMithi\mithi-app
   npm install
   ```

2. Start the dev server:
   ```bash
   npm run dev
   ```

3. Open: `http://localhost:5173`

## Vite Proxy Configuration

The React frontend (port 5173) proxies backend calls:
- Frontend calls `/backend-php/login.php`
- Vite forwards to `http://localhost/NewMithi/mithi-app/backend-php/login.php`
- No CORS issues during development

## Production Build

```bash
cd C:\NewMithi\mithi-app
npm run build
```

The `dist/` folder contains static files. Serve them with:
- Apache (copy to htdocs)
- Nginx
- Any static host

Point the backend to the same domain to avoid CORS.

## Troubleshooting

**"Database connection failed"**
- Check MySQL is running: `mysql -u root -p`
- Verify credentials in `backend-php/database.php`

**"Non-JSON response"**
- Check PHP error log: `tail -f /path/to/php_error.log`
- Test backend directly: `http://localhost/NewMithi/mithi-app/backend-php/product_listing.php`

**"Cannot GET /backend-php"**
- Verify Apache is serving files at `http://localhost/NewMithi/mithi-app/backend-php/`
- Check Vite proxy config in `vite.config.js`

## File Structure

```
mithi-app/
├── backend-php/           ← Existing PHP files (unchanged)
│   ├── login.php
│   ├── mithi.php
│   ├── product_listing.php
│   ├── shopping_cart.php
│   ├── Auth.php
│   └── database.php
├── src/                   ← React frontend
│   ├── pages/
│   ├── components/
│   ├── api/auth.js        ← Calls existing PHP files
│   └── main.jsx
├── vite.config.js         ← Proxy: /backend-php → Apache
└── package.json
```

## Default Login

If you have seed data:
- Email: `test@mithi.com`
- Password: `password123`

Otherwise, use the Sign Up form at `/login#signup`.
