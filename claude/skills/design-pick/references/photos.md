---
title: Photos in a round
description: How a design-pick round makes, changes, and checks a photo an arm uses, covering the order to work in, enlarging, changing one thing, color, a night scene, the full-size look, a photo the operator supplied, and a real person in one
---

# Photos in a round

Read before making or changing a photo an arm uses, and skip it on a round with none. These rules hold on any image model, so each says what to look for and none gives a setting. How an image is found, generated, or saved is Frameboard's, per `frameboard image --help`.

## Settle the photo first

Finish the photo before taking any screenshot that contains it. A screenshot taken earlier holds the old photo, and every one has to be taken again after a fix.

## Whose photo it is

These limits win over every section below.

- Change a photo the operator supplied only where they asked. Work on a copy and keep the original.
- Leave a real person's face, body, and clothes as they are, and keep them outside every mask

A photo showing a real person is never redrawn whole, since even a light redraw changes a face.

- Enlarge it by scaling alone, and stop at the scaled copy
- Change one thing in it only with a tool that takes a mask
- Keep skin the color it is under any color change, and drop the change where it cannot

## Making it larger

Scale the original up first, then redraw the scaled copy lightly to bring back detail. Asking a model to redraw it at the larger size moves shapes, such as a window that lands somewhere else.

- Lay the result over the scaled original and compare the edges. Redraw more lightly where a shape moved.
- Stop at the scaled copy where it already looks sharp at the size the page shows it

## Changing one thing

Change one thing at a time inside a mask with a soft edge, and keep the original pixels everywhere outside it. Redrawing the whole picture to remove one object smears what stood around it.

- Use a tool that takes a mask. Where the one at hand takes none, lay the changed area back over the original through a soft mask.
- Cover the object's shadow and reflection with the mask too, since either one left behind gives the edit away

## Color

Correct color with one adjustment over the whole picture. Matching one area to another leaves a halo where they meet.

Ask of a night scene whether it holds any warm or neutral tone, such as a lit window or grey stone. One where everything has turned blue reads as fake, so bring some of the original color back.

## The full-size look

Look at the photo at full size before the round goes out, one image pixel to one screen pixel. A preview or the round's composite is too small to show these faults.

- Look at each changed area and its edges, and at the whole picture after a redraw or on a newly generated photo
- Look for a straight line that bends, a smear, a patch that repeats, and a grid or blocks in water, sky, or another smooth area
- Fix a fault this round made and look again, since a flawed photo makes the whole page look machine-made
- Report a fault that was already in a photo the operator supplied, and leave it unless they ask

## Source and license

Keep the source and the license beside the file, and carry both over to every changed copy. For a generated photo the source is the model and the prompt.
