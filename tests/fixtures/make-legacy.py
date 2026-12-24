#!/usr/bin/env python3
"""Makes the 1.x databases that src/legacy_tests.blood imports. Run it only to change them:
    python3 tests/fixtures/make-legacy.py
legacy/ is an ordinary site. legacy-wal/ is the same site as a crash leaves it: its last changes
are only in the write-ahead log. They are called .sqlite because git ignores .db; the tests copy
them to site.db and site.db-wal."""
import json, os, shutil, sqlite3, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = """
CREATE TABLE site (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE social_links (id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT NOT NULL, url TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE page_config (page TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE contact_smtp (id INTEGER PRIMARY KEY CHECK (id = 1), host TEXT, port INTEGER, user TEXT, pass TEXT, from_email TEXT, to_email TEXT);
CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE plugin_config (name TEXT PRIMARY KEY, config TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE galleries (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', cover TEXT, order_num INTEGER DEFAULT 99, created_at INTEGER NOT NULL);
CREATE TABLE gallery_photos (gallery_id INTEGER NOT NULL REFERENCES galleries(id) ON DELETE CASCADE, category TEXT NOT NULL, filename TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (gallery_id, category, filename));
"""
photos = [f"wedding/sample-0{i}.jpg" for i in range(1, 8)]
home = {
    "page_description": "Help text that nobody wrote", "og_title": "Ana Reyes, photographer", "og_description": "Weddings and portraits",
    "layout": ["subheading", "showcase", "immersiveGallery", "testimonials", "cta"],
    "hero": {"heading": "Light, kept", "subheading": "Based in Lisbon.", "cta1": "View portfolio", "cta2": "Write to me",
             "slideshow_interval": 4500, "overlay_opacity": 0.2, "ken_burns": False, "parallax": False, "photos": photos[3:5]},
    "services": {"enabled": True, "heading": "What I do", "subheading": "Whole days."},
    "showcase": {"enabled": False, "heading": "Showcase", "items": [
        {"type": "gallery", "slug": "best-of", "title": "", "description": "A few favourites"},
        {"type": "category", "slug": "wedding", "title": "Weddings", "description": ""}]},
    "selectedWork": {"enabled": False, "heading": "Selected work", "photos": photos[:3]},
    "testimonials": {"enabled": True, "heading": "Testimonials", "testimonials": [{"quote": "It’s us.", "author": "Sarah & Michael", "role": "Clients"}]},
    "cta": {"enabled": True, "heading": "", "body": "Tell me about it.", "button": "Get in touch"},
    "immersiveGallery": {"enabled": True, "text": "A different way of seeing.", "eyebrow": "Portfolio", "intensity": "balanced", "scrollLength": "long", "atmosphere": "none",
        "mobilePhotos": photos, "mobilePositions": None,
        "desktopPhotos": photos[:4], "desktopPositions": [
            {"x": -26.398, "y": -34.174, "w": 44, "h": 22, "z": 20, "br": 12, "cropX": 31.5, "cropY": 70, "cropZoom": 1.35},
            None,
            {"x": 5.5, "y": 7, "w": 0, "h": 0, "z": 3}]},
}
pages = {
    "home": home,
    "about": {"og_title": "", "og_description": "", "photographer": {"name": "Ana Reyes", "email": "ana@example.com", "intro": "Hello.", "bio": "One.\n\nTwo.", "photo": "/photos/full/portrait/me%20now.jpg"},
              "gear": {"heading": "My gear", "equipment": ["Leica M6"]}, "call_to_action": {"heading": "Say hello", "link": "Write"}},
    "contact": {"og_title": "Contact", "og_description": "", "format": {"heading": "Write to me", "subheading": "I answer.", "submitBtn": "Send"}},
    "notFound": {"heading": "Lost", "message": "Nothing here.", "button": "View photographs"},
    "portfolio": {"og_title": "Galleries by Ana", "og_description": "All of them"},
}
site = {"theme": "theme-rose-pine", "page_description": "", "title": "Ana Reyes", "description": "Photographs", "toggle_demo": "false",
        "og_image": "/photos/full/wedding/sample-01.jpg", "og_image_alt": "", "og_image_width": "1200", "og_image_height": "630", "og_locale": "pt_PT"}

def fill(c):
    c.executescript(SCHEMA)
    c.executemany("INSERT INTO site VALUES (?,?)", site.items())
    c.executemany("INSERT INTO page_config VALUES (?,?)", [(k, json.dumps(v)) for k, v in pages.items()])
    c.executemany("INSERT INTO social_links (platform,url,position) VALUES (?,?,?)", [("instagram", "https://instagram.com/ana", 1), ("flickr", "https://flickr.com/ana", 0)])
    c.execute("INSERT INTO contact_smtp VALUES (1,'mail.example.com',465,'ana','s3cret \"x\"','site@example.com','ana@example.com')")
    c.execute("INSERT INTO plugin_config VALUES ('grain','{}',1)")
    c.executemany("INSERT INTO galleries VALUES (?,?,?,?,?,?,?)", [(1, "later", "Later", None, None, 99, 5), (2, "best-of", "Best of", "The best", "wedding/sample-02.jpg", 1, 9)])
    c.executemany("INSERT INTO gallery_photos VALUES (?,?,?,?)", [(2, "wedding", "sample-03.jpg", 1), (2, "cars", "sample-01.jpg", 0), (1, "cars", "sample-02.jpg", 0)])

with tempfile.TemporaryDirectory() as tmp:
    path = os.path.join(tmp, "site.db")
    c = sqlite3.connect(path)
    c.execute("PRAGMA journal_mode = WAL")
    fill(c)
    c.commit()
    c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    for name in ("legacy", "legacy-wal"):
        os.makedirs(os.path.join(HERE, name), exist_ok=True)
    shutil.copy(path, os.path.join(HERE, "legacy", "site.sqlite"))
    c.execute("UPDATE site SET value = 'Ana, later' WHERE key = 'title'")
    c.execute("INSERT INTO galleries VALUES (3,'new','New','',NULL,0,10)")
    c.commit()
    for end in ("", "-wal"):
        shutil.copy(path + end, os.path.join(HERE, "legacy-wal", "site.sqlite" + end))
    c.close()
