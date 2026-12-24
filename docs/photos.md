# Photos

## Folders

Each folder in your photos folder is a category. Its name becomes the address: `wedding/` is at
`/galleries/wedding/`, unless a gallery you made has that address. Phos reads JPEG, PNG and WebP files. It
ignores files and folders whose name starts with a dot, and the folders that network drives, archives and
Windows put there, such as `@eaDir`, `#recycle`, `__MACOSX` and `$RECYCLE.BIN`.

You can add photos in the admin area or copy them into the folders. After copying, choose "Look for
new photos" in Settings, or restart Phos.

Move, rename and delete photos in the admin area rather than in the folders. Then your pages, your draft,
undo and earlier versions all follow. A photo you move by hand is a new photo to them.

When a photo is not there, because its disk is away or you took the file out by hand, its places on your site
stay empty until it is back, or show another photo where Phos chooses. Its name and words are kept for it: another
photo with the same name gets a number, such as `harbour-2.jpg`. When you upload the very same file again, it gets
its name, its words and its places back, even if the file is called something else by now. The name of a category
that is away is kept in the same way. To put a newer file in the place of an old one, use "Replace the file".

Some systems leave an empty folder where a disk was. Phos takes that for the category. If you add a photo there while
the disk is away, it lies in that folder, and once the disk is back nobody sees it, Phos included. So bring the disk
back first.

Your originals are never changed. Deleting photos or a category, or replacing a photo with another file, moves
the old ones to a folder in `.trash/` in the photos folder, named after the moment. Their names and
descriptions are in the `_meta.yaml` beside them. If the folder of a category is a disk of its own, its photos go
there and the empty category stays, because Phos cannot take a disk away. To get a photo back, move it to its
category by hand, copy its words into the `_meta.yaml` there if you want them, and look for new photos. You then
choose its places on your site again. Empty `.trash/` yourself when you need the space.

The smaller copies that Phos has made of a photo go with it. From the moment you delete or replace it, nobody gets
them any more, not even with their address, and Phos removes the files soon after. What others have already kept is out
of its reach: a visitor's browser, a search engine, or a service such as Cloudflare in front of your site. Phos tells
such a service to ask again after a day. If a photo has to be gone sooner, empty its cache there.

Phos can be stopped at any moment, even by a power cut. When it starts again it finishes a move or takes it
back. If one of the two folders is away by then, the photo stays in the other one. What is still in the first is not
shown, and goes when the folder is back. When Phos moves or deletes a photo and may not take the old file away, it does
not show that file any more either, and removes it as soon as it may.

Unfinished uploads are in `.phos/` in the photos folder, and Phos clears them away when it starts. It leaves every
other hidden file alone, because that may be yours. So after a power cut, or after Phos could not move a photo that is
locked in the Finder, you may find one such as `._meta.yaml.blood-tmp-12-3`. You can delete it.

## Words

Names and descriptions are kept in a `_meta.yaml` file in each folder, so they travel with the photos.
The admin area writes it, and you can edit it by hand:

```yaml
name: Portraits
description: Environmental and studio portraits
order: 3
offer_service: true
cover: sample-01.jpg
photos:
  sample-01.jpg:
    title: Natural light
    description: A woman by a north-facing window
    hero_priority: 10
    focus: 50% 30%
```

| Key | What it does |
| --- | --- |
| `order` | Lower comes first. `1.5` puts a category between those at `1` and `2`. |
| `offer_service` | Lists the category under services on the home page. |
| `cover` | The photo that stands for the category. The first one if missing. |
| `hero_priority` | When no photos are chosen for the first screen, the highest numbers open the site. |
| `focus` | The point that stays in view when the photo is cropped, from the left and from the top. Without it Phos uses the point it found. |

Keys that Phos does not know are kept. Comments are lost when the admin area writes the file.

A file that is not valid YAML counts as empty. When you change words in the admin area, Phos keeps the damaged
file as `_meta.damaged-1.yaml` and writes a new one. It does the same when a list or a line of text is where Phos
keeps the words of a photo. Until you have repaired a damaged file or taken it out, Phos does not add, move, replace
or delete photos of that category, because it cannot tell which words belong to which. That also goes for a
`_meta.damaged-1.yaml` that is not valid YAML. Nor does it change the order of the categories while a `_meta.yaml` is
damaged. The message names the file.

## Developing

Phos makes smaller copies of every photo in the background, up to 480, 800, 1200, 1800, 2560 and
3840 pixels wide. A photo that is narrower than a step ends at its own width. The site works
meanwhile, and photos appear as they are ready.

It also reads the colour of the light, five colours of the palette, the brightness where text would
sit, a point of focus, a tiny blurred version, and what the camera recorded: lens, aperture, shutter
speed and ISO.

Phos keeps to the colours that a photo has by its profile, such as sRGB, Display P3 or Adobe RGB. One that was saved
for print, in CMYK, looks different: the inks are turned into colours without their profile. The log and the admin
area name such photos. Export them as sRGB and replace the file.

Developed photos are JPEG, because Blood has no AVIF or lossy WebP encoder yet. They are kept in the
cache folder, a volume named `developed` in the compose file. You can delete it at any time. When you take a photo out
of its folder by hand, its smaller copies stay there in case its disk is only away, though nobody can open them.

As a guide: 16 photos of 1 to 12 MB took 11 seconds on one core of a recent Mac, needed up to 240 MB
of memory while developing, and became 51 MB of developed photos.
