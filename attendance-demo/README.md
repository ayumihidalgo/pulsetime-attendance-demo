# PulseTime Attendance Demo

Vercel-ready Next.js + PWA attendance demo featuring:
- First-sign-in 5-point facial enrollment & descriptor verification (`face-api.js`)
- Manual Clock In / Out with optional selfie & office geofence radius check
- Tap Out / In for client visits & errands
- Auto-playing department In/Out TV Board (`/board`)
- Supabase PostgreSQL schema (`supabase/schema.sql`) with localStorage demo fallback

## Quick Start
1. `npm install`
2. Add `face-api.js` model weights into `public/models/`
3. Copy `.env.local.example` to `.env.local` (optional for Supabase)
4. `npm run dev`
