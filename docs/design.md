# Design

Phos means light, and light is the only colour on the site. The bold thing on every screen is a photo;
everything around it is quiet.

## Light

The interface has no colour of its own. Paper and ink are near white and near black, and the palettes
change only those two. Every other hue comes from the photos on the screen.

On a dark page every photo lights the wall it hangs on, with the colours it has at each of its edges. A
sunset leaves red on its right and blue above it, and two photos light the gap between them together. On
white paper nobody would see light, so there a photo has the soft shadow of a print, tinted with its colours.
A photo that fills the window has no wall around it and lights only what follows it. Point at one photo of a
wall, and it shines while the others step back a little.

All of that is one small canvas behind the page (`web/site/js/air.js`). It is 132 points wide and drawn from
the blurred versions of 20 pixels that every page brings along, so it asks for no other file. A page of very many
photos brings them for the first 48, and the others are made small once they have loaded. Without JavaScript the
wall is plain.

Somebody who comes from another site begins in the dark. The light comes on in the mark of the name and
crosses the first photo. That takes two seconds, once, and not for somebody who moves around on the site,
asks for less motion or comes back.

Phos also measures how bright a photo is where words sit. On most photos the words are white, and the photo
gets just dark enough behind them. On a bright one they are black and it gets a little lighter, so that snow
stays snow and a white studio stays white. A phone shows another part of a photo than a desktop window does,
so the same photo can carry black words on one and white ones on the other.

## The first screen

One photo fills the window, with a headline set on it in plain ink. Scrolling steps back from it until it
is one print on a wall, among up to five others that hang at slightly different distances. hero.css works
out where every print starts from where it hangs in the end, so nothing but the photo can be seen before
the visitor moves. You can also keep the first screen still.

The headline has the room between the site's name and the text, and is as large as looks good or as large as
fits, whichever is less. The server knows how wide each letter is and works out what fits on one line, on
two, on three (`src/view/fit.blood`), so no script measures anything and nothing jumps. A long headline is
set smaller, and the photo gets darker behind it as far up as it reaches.

Where the words do not fit, nothing is squeezed. The headline has the window to itself, and the text and the buttons
begin where the window ends, so that nothing to press ever lies under the menu when the page opens. The first screen
scrolls to its end, over a photo that stays where it is, and only then does the photo step back. That happens with a
lot of text or long buttons on a phone that lies on its side, and with a word that has no end. How high the first
screen is comes from an unseen copy of its words, in which the place of the menu is kept free (`hero__stand` in
hero.css).

The title of the photo stands under it once it hangs on the wall. A long one stands below the wall and scrolls by.

## Selected work

The selected work is a wall of whole photos in lines that all reach the same margins. Nothing is cropped, nothing has to be
pushed sideways, and the heading hangs in the first line as if it were one of the photos. Where a line ends depends on the
shape of the window. The server breaks the lines for a tall window, a wide one and a very wide one
(`src/view/home/work.blood`), and home.css takes the one that fits. On a phone a wide photo has a line to itself and two
upright ones share one. A very tall print keeps its proportions inside a wider space for its caption. A panorama gets
its own line if sharing would squeeze the next caption into a strip.

The order is the owner's. Without a choice Phos mixes eight photos from all categories, in an order of wide and upright ones
that makes good lines, and leaves out what hangs on the first screen as long as there are others.

Photos that hang side by side come up at slightly different speeds. They are level by the time their line is in the window.

## Galleries

On the galleries page each gallery is a spread, as in a photo book: the cover large, up to six more photos beside
it in one to three lines, and its name below. The cover hangs on the left in one spread and on the right in the next.
Nothing is cropped and nothing has to be pushed sideways. The server works out the lines so that both sides end at
the same height (`spread` in `src/view/gallery.blood`). A gallery with a single photo has its name beside it, a site
with more than five galleries shows them in two columns, and a phone shows the cover with one line under it.

A gallery opens on its cover, full screen, and goes on in lines of photos
that all reach the same margins. No photo is cropped there, and a tall one is not left alone at the end. The
page closes with the cover of the next gallery. A category gets the same page as a gallery you put together,
because a visitor cannot tell one from the other.

## The end of a page

Every page ends with the logo and the name, as wide as the window allows. The point of light in the mark
shines on the letters and fades with the distance; it comes on as the end of the page scrolls into view.

Before that, the home page and the page about you close with an invitation on a photo that fills the window.

## Glass

Things you operate are made of clear glass: the dock, buttons, the category switcher, the panels of the
admin area. The glass is thin, with a hair of light on its edge. If you notice it before you notice the
photo, there is too much of it.

One button of a section is not glass but a lamp: plain ink, with the words cut out of it. It is the one that
most visitors are there for, and it shines when somebody points at it.

Type is never glass. Photos are not either: they keep their corners and have no frame,
except where you round a corner in a scene. That is how you tell a picture from a control.

It blurs what lies behind it and makes it a little darker or lighter. It does not bend the photo or give
it coloured edges.

## Motion

Scrolling drives the motion, and Phos never takes over the scroll wheel. Nothing plays by itself, apart
from the first photo, which settles once when the page opens, and the light that comes on in front of it.

From one page to the next, light sweeps across the window from left to right and the new page is behind it. A
photo that is on both pages travels from its place on one to its place on the other.

In a scene each photo hangs at a distance you choose. Close ones pass quickly and grow large, far ones
move little, as they would from a moving camera. A photo that comes too close to look at fades away.

## Graphics memory

A browser paints whatever grows on screen at the largest size it will reach. On a large display that is
30 to 80 MB for each layer, and a page that asks for more than it gets is shown with pieces missing. So
everything that grows is one of two things:

- A single photo with nothing else in its layer: no placeholder under it, no line around it, no clipped
  edge. The browser then keeps it at the size of its file. `web/site/js/photo.js` sees to that once a
  photo has loaded.
- A small canvas for whatever is soft, such as light, dust, dusk or a photo far out of focus. The graphics
  chip enlarges it for free.

A photo that fills the window is the most expensive thing on a page. On displays with two pixels to the point
the browser is asked for a sixth less than it could show (`covering` in `src/view/parts.blood`). On a laptop
that is a file 2560 pixels wide instead of 3840: half the download, less than half the memory, and no
difference to the eye.

What a page takes is measured against two pages without any design: one shows the very same image files at about
the same sizes, the other shows every photo as wide as the window.

```sh
node tests/graphics.mjs http://127.0.0.1:8080/
```

The numbers are what Chromium's renderer reports for the page itself: the tiles it has painted (`cc/tile_memory`)
and the photos it keeps decoded (`cc/image_memory`). They are good for comparing pages. They are not the graphics
memory of the machine, because the browser's graphics process, the window and the driver need more. This is the home
page with every section and the 16 sample photos, in a window of 1440 by 900 points, two pixels to the point:

| | Home page | Same files, no design | Photos as wide as the window, no design |
| --- | --- | --- | --- |
| Right after scrolling through all of it in ten seconds | 295 MB | 180 MB | 415 MB |
| Ten seconds later, untouched | 140 MB | 165 MB | 400 MB |
| Back at the top, after ten more seconds | 145 MB | 140 MB | 365 MB |

So the design costs something while you scroll: two thirds more than the same files on a plain page. That is also
the most it takes on the way. About half of the 295 MB are tiles that Chromium no longer shows and keeps for some
seconds to paint on again. Once the page rests they are gone, and it takes about as much as the plain one.

Chromium's task manager shows more, because it adds the browser's own work. Compare a page there with another
page full of photos. The device emulation in the developer tools enlarges the picture but not the memory.

## Type

There are two typefaces. Playfair Display writes the name of the site beside the logo, and headings, the names of
galleries and services, and the quotes are set like it. Commissioner is for everything to read and to press, and Look
offers three forms of it. The admin area stays with Commissioner. Type is always plain ink.

The names in Collections and the heading over the selected work fill the room they have, like the headline of the
first screen. Other headings are never larger than what keeps their longest word on one line, so
`Unternehmenskommunikation` stays whole on the smallest phone.

There is a least size for everything: headings are never smaller than the text around them, and nothing is smaller
than 14 px. A word may only break when it is longer than 15 times the size of its letters, which no ordinary word is.
Then it takes the lines it needs, and its section grows.

Words that do not fit a pinned section leave it. A name without an end in Collections, or more than about eight lines on
a panel, makes it taller, and that one scrolls by, over a photo that stays. A scene with a lot to say shows its first
lines while it stands still and the rest as it moves on. The words of the selected work stand beside the first photo, and
above all of them when they are too long for that place. No words are ever shortened.

The buttons under the quotes stand close to the quote that is shown, however long the others are. The space changes
while one quote gives way to the next, and what a visitor reads further down does not move. Without JavaScript there
are no buttons, and the longest quote sets the height.

## How pages adapt

| When | Then |
| --- | --- |
| The visitor's device is set to dark or light | The site follows, unless you fixed one in Look |
| The window is narrower than 768 px | A scene uses its phone arrangement |
| The window is taller than it is wide | The words of the selected work stand above its photos, which hang in shorter lines |
| The window is narrower than 960 px | The services are an index: a row for each, with its photo at the end. Names with a very long word stand above the photos |
| The device asks for less motion, or Look is set to still | Everything stands still as a composed page, without long empty stretches |
| Look is set to calm | Gentle fades stay. Travel and pinned sections go |
| The device asks for less transparency, or glass is set to solid | Glass becomes an opaque surface |
| The browser has no scroll-driven animations | A small script moves the first screen and the scenes. Other sections stand still |
| Words do not fit the window | The first screen gets taller, and the words of the selected work stand above its photos |
| JavaScript is off | All photos, words and links are there. The wall around the photos is plain |
| The page is printed, or the device replaces all colours | The wall is plain |
| A photo is not loaded yet | Its blurred version and colour hold the place |
