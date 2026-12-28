# Admin guide

The admin area is at `/admin/`. It shows your real site, with panels floating over it. What you change
appears on the page at once and is saved as a draft. Visitors see nothing until you choose Publish.

## Getting around

The dock has nine places: Home, Scene, Photos, Galleries, About, Contact, Look, Inbox and Settings.
The number keys 1 to 9 open them.

| Keys | What they do |
| --- | --- |
| ⌘Z, ⌘⇧Z | Undo, redo |
| ⌘S | Save the draft now |
| ⌘⇧P | Publish |
| `\` | Show or hide the panel |
| Esc | Back to the list |
| `?` | Show all keys |

On Windows and Linux, use Ctrl and Shift.

⌘Z goes back one step after the other. "Undo" in a message takes back what the message says and leaves alone
what was changed since, here or in another window. If something since then builds on it, nothing is undone, and
Phos says why.

## Home

The first screen has a heading, text, two buttons and photos. The first photo fills the screen. Up to
five more hang around it once the visitor has scrolled a little; Phos chooses the ones you leave out.
"When scrolling" can also keep the first screen still. "Fade the photo" helps when the words are hard to
read.

Below it come sections. Drag them into order and switch them on or off: an opening text, scenes,
selected work, collections, services, quotes, and an invitation to get in touch. Every section but the
scene appears once. A field you leave empty is left out of the page.

Under a collection there is room for eight lines of text, or four on a phone. The gallery's own page always
shows its whole description.

Each quote stands next to a photo. Choose one, or let Phos pick: "Wedding client" under a name brings a
photo from your weddings, anything else one from the category of the first screen.

## Scenes

A scene is a collage that visitors fly through as they scroll. In Scene you place the photos yourself:

![The scene editor: photos on the stage, and below it the same photos seen from above, by distance](images/scene-editor.jpg)

- The first photos you add hang as a wall, whole and in rows. "Arrange" has other starting points.
- Drag a photo to move it, and a corner or a side to resize it. Edges snap to other photos and to the
  centre.
- The list orders photos from the closest to the furthest. Close photos rush past, far ones drift.
- Crop a photo inside its frame, round its corners, or hide it.
- Phones have their own arrangement. Switch between the two and look at both.
- Turn the scene to see its depth, or play it through as a visitor would.

Depth, length and atmosphere set how it feels. The words appear after the last photo. A scene shows at
most eight photos at a time on large screens and six on phones; the closest ones win.

## Photos and galleries

A category is a folder of photos. A gallery is a selection you make from any category. Visitors find both
side by side on the galleries page. An unlisted gallery opens only from its link, which is useful for a
client, but anyone who has the link can see it.

Give each photo a description. Screen readers read it aloud and search engines use it. The point of
focus decides what stays in view when a photo is cropped. Phos looks for one in every photo. Set your own
where it is wrong, or let Phos choose again.

"Replace the file" puts a newer version of a photo in its place. Name, description and every place on
your site stay. When you move a photo to another category, your pages follow.

What you do with a photo is about the picture you saw. If its file was replaced in the meantime, in another
window or in the folder, Phos does not move, delete or change the new picture, and does not put it into
your site. It shows you the new one and says which photo it was, so that you can choose again.

You can drop new files on a gallery. They go into a category first and then into the gallery, in the order
you chose them. If the connection breaks on the way, Phos sends the file again as soon as it can, and adds
it only once. "Stop waiting" ends that. The photo may have arrived all the same, so look before you add it
again.

Before you delete a photo, Phos lists where it is used and which of those places visitors see now. Where you
chose nothing, Phos picks a photo itself; the list says so, and another one takes that place. If the photo
is shown somewhere else by the time you answer, Phos asks again. It does the same when a category you want
to delete holds other photos by then than the question said. Deleting moves files to `.trash` in your
photos folder. Nothing is erased. See [Photos](photos.md).

If a photo is deleted or its file is replaced elsewhere while you write about it, your words cannot be saved
any more. The same can happen to a quote, a scene or a gallery that another window takes out of the site. Phos
says so and keeps your words until you have copied them or let them go. You can publish again after that.

## Look

- **Light:** dark, light, or whatever the visitor's device uses.
- **Paper and ink:** the background and the text. All other colour comes from your photos.
- **Glass:** clear, frosted or solid. Solid is the easiest to read.
- **Letterforms:** three voices of the typeface for text. Headings, names and quotes are set like the name of the site.
- **Motion:** full, calm or still. Visitors who ask their device for less motion always get the still
  version.

## Name and logo

In Settings. Both stand small at the top of every page and large at its end. Until you add a logo of your
own, the mark of Phos stands there. If your logo has the name in it, choose Logo under "On every page"; if
you want no logo, choose Name.

Use an SVG, or a PNG with a transparent background. When the shape of your logo says it all, Phos shows it
in the colour of the text, so it can be read on every photo, in dark and in light. Any other logo is shown
as it is. "Show its original colours" keeps the colours of a logo that Phos would show in the colour of the
text. Look at it on the page beside the panel; visitors see the change when you publish.

A file that cannot be drawn is refused, and the logo you have stays.

## Publishing

Publish makes the draft live at once, as it is when you click. What you change or add while Phos is still
publishing stays in your next draft. Phos keeps the last 50 published versions. In Settings, under
"Earlier versions", you can put one back into your draft and look at it before you publish. Phos tells you
when photos of that version were deleted since then, or when their files are not in the photos folder right
now. The list also says which version visitors see. If that one could not be kept, for example because the
disk is full, it says that too.

Only what you have seen is published. When another window has changed the site, a message says so as soon as
your window knows. After that ⌘⇧P opens the list of changes first instead of publishing at once. If those
changes have reached your window after you chose Publish, nothing is published either: have a look, then choose
again. The same goes for discarding your changes and for putting back an earlier version.

If you have changed the site in both windows, Phos asks which version to keep. You can put that question away
and go on. Nothing is saved until you decide, and Phos keeps saying so.

If the connection breaks while Phos discards your changes or puts back an earlier version, it finds out what
became of that as soon as it can. What you type until then is kept, and saved into the site that comes.

While photos are still on their way into a gallery or a scene, Phos asks whether to publish without them or
to wait until they are there and can be shown. Either way it publishes the site as it was when you chose. If
one of the photos cannot be used, Phos asks again.

Some things do not wait for Publish: photos, their descriptions and categories, the logo and icon, and
the mail server.

## Messages

Messages from the contact page arrive in Inbox. To get copies by email, enter your mail server in
Settings and send a test email. If a copy cannot be sent, the message is still in Inbox. Port 465 uses
TLS from the start; other ports switch to it. Phos never deletes a message by itself. If the inbox is
full, it says so and takes no more until you delete some.

## If you cannot sign in

The password is the `ADMIN_PASSWORD` variable. To change it, edit `.env` and run `docker compose up -d`.
After several wrong attempts Phos makes you wait a little longer each time. Restarting Phos signs
everyone out.
