# Student Course Planner

A single page web app that helps university students build semester schedules, find time clashes and export a printable PDF timetable.

**Live site:** https://close-palegoldenrod-camel-94.hostingersite.com

## Features
- CSV import with preview (try `sample-courses.csv`)
- Course list with search, filters and sorting
- Schedule builder and weekly timetable
- Time conflict detection
- PDF export
- Sign up, sign in and profile photo

## What is in this repository
This is the deployable build of the project. The front end in `assets/` is compiled (React, Vite), so the original React source files are not included. `auth-scp5.js` (sign in and profile) and `api/index.php` (accounts) are readable source.

## Run it locally
Needs PHP 8 with SQLite (pdo_sqlite).

```
php -S localhost:8000
```

Open http://localhost:8000 and create an account.

## Deploy on Hostinger
1. In hPanel, make sure SSL (https) is active and PHP is version 8.
2. Open File Manager, then `public_html`. Back up any existing files.
3. Upload all files and folders from this repository, including `api/`, `assets/` and `.htaccess`. `index.html` must sit directly in `public_html`.
4. Open the site, press Ctrl + F5, create a test account, import `sample-courses.csv` and download the PDF.

### Accounts database
The database is created automatically, in `scp_private/` outside `public_html` when the host allows it, otherwise in `api/data/`. Keep that folder when updating the site, and never upload it to GitHub.

## Limitations
Course prerequisites are not checked, and there is no password reset.

## Credits
Built with AI assistance (Claude).
