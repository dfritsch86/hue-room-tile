# Changelog

## 0.14.2 (2027-01-02)

- Long scene names now shrink and wrap to two lines in the room header. An ellipsis marks any text that still doesn’t fit.

## 0.14.1 (2027-01-02)

- Removed the extra power button from the pop-up header. Tap the room icon to switch the lights on or off.

## 0.14.0 (2027-01-01)

- See the active scene, light count and average brightness above the full-width room slider. Switch the room on or off from the header.

## 0.13.0 (2027-01-01)

- Find room controls above the lights and activate scenes with one tap. Lights that are off now have grey switches that you can still tap.
- Open the tile dialog from a dashboard link or notification with an optional deep link.
- Keep the tile and dialog up to date as entities change. Respect custom tap actions and restore keyboard focus when navigating the dialog.

## 0.12.1 (2026-12-31)

- Version bump to stay in sync with the other cards.

## 0.12.0 (2026-12-30)

**New**
- Other cards and badges on the same page can open the pop-up, for example a badge of the room. See [Open it from elsewhere](https://github.com/dfritsch86/hue-room-tile#open-it-from-elsewhere).

**Better**
- The readme says at the top which integration the card needs, and has a section about the pop-up.

**Fixed**
- The pop-up no longer stops updating when the dashboard is rebuilt while it is open, for example after a lost connection. Everything in it stays up to date.

**Changed**
- The card now needs Home Assistant 2026.9 or newer (before: 2026.8).
- From now on, Hue Room Tile, Dyson Tile and Heater Tile always have the same version number, because they share a part of their code.

## 0.11.0 (2026-12-30)

**Better**
- You can now see at a glance whether a switch in the pop-up is on: **on** has the full color, **off** a light version of it with a colored icon. Before, both had the same color, or a light that was off had a grey switch that looked disabled.
- Grey now only means that a switch cannot be used at the moment, such as **Movement** while no dynamic scene is active.

## 0.10.0 (2026-12-29)

**New**
- **State content**: choose what the tile says below its name, and in which order: state, lights on, brightness, active scene, moving scene, color temperature and last changed. **Hide state** leaves only the name. In YAML: `state_content` and `hide_state`.
- **Features**: add the brightness slider and the scene menu one by one with **Add feature**, put them in any order, and choose whether they start next to the name or below it, all as on Home Assistant's own tile. In YAML: `features` and `features_position`. The old options `show` and `slider_position` keep working.
- Both features also work on Home Assistant's own tile card, for Hue rooms and zones.
- **Start dynamic scenes moving**: a dynamic scene that you choose on the card starts moving right away. In YAML: `start_dynamic`.
- **Hide the dynamic scene controls** in the pop-up. In YAML: `hide_dynamic`.
- **Icon actions**: choose what a tap, a hold and a double tap on the icon do. A tap still switches the room by default. In YAML: `icon_tap_action`, `icon_hold_action` and `icon_double_tap_action`.

**Better**
- The card's settings are grouped in folded sections, like those of Home Assistant's own tile.
- The icon and the name are now Home Assistant's own elements. They follow the font sizes, colors and icon shape of your theme, and react to the mouse, presses and the keyboard like the tile card.
- The pop-up greys out **Speed** while the dynamic scene stands still, because Hue only takes a new speed by starting the scene.

**Fixed**
- The speed slider no longer shifts a little when you switch the movement.
- The color temperature slider has the same space on all sides.

**Changed**
- There are no plain browser controls any more in case an update of Home Assistant removes an element that the card uses.

## 0.9.0 (2026-12-29)

**New**
- **Dynamic scene** in the pop-up, below the scenes: let the active scene move through its colors, and set the speed. It is greyed out while no dynamic scene is active, and rooms without dynamic scenes do not have it.
- **Scenes in the pop-up**: choose in the card's settings between round tiles, as before, and a drop-down menu in one line. In YAML: `scenes_style`.

**Better**
- The icons follow the state like those of Home Assistant's own tiles: crossed out while the room or a light is off.

## 0.8.3 (2026-12-29)

**Fixed**
- The tile has the same height as Home Assistant's own tiles next to it. Before, a tile with the scene menu or with the slider on its own line was a little shorter.
- The slider and the scene menu sit in exactly the same place as the controls of Home Assistant's own tile, also with themes that have thicker borders or none. The slider next to the name is a few pixels narrower for that.

## 0.8.2 (2026-12-29)

**Better**
- **Color temperature** in the pop-up has the round warm-to-cold symbol that Home Assistant uses in the details of a light.

## 0.8.1 (2026-12-29)

**Better**
- The **Color temperature** slider covers only the whites that all lights of the room can show. Before, a single light with a very wide range squeezed the usual whites into a small part of the slider.

## 0.8.0 (2026-12-29)

**New**
- **Scene when switching on**: choose a scene in the card's settings, and the icon starts it when it switches the room on. Lights that the scene leaves off stay off. In YAML: `turn_on_scene`.
- A slider from warm to cold white for the whole room: unfold **Color temperature** at the bottom of the pop-up. Lights that are off stay off, unless the whole room is off.

**Changed**
- The scenes on the tile are now a drop-down menu instead of a row of buttons. Choose a scene to start it. The menu always shows the active scene, also if it was started in the Hue app or with a switch.
- A tile with scenes and without the slider next to the name now takes half the width by default. A width that you have set yourself stays.

## 0.7.0 (2026-12-29)

**New**
- Choose what the tile shows next to the name of the room, with **Show on the tile** in the card's settings: the slider, the scenes, both or nothing. In YAML: `show`.
- The scenes are a row of buttons that you can swipe sideways. The active scene has the color of the room and always scrolls into view.

**Changed**
- `slider_position: none` is now `show: nothing`. The old way still works.

## 0.6.0 (2026-12-29)

**New**
- The tile and the lights in the pop-up are colored while you press them, like Home Assistant's own tiles. The whole tile now opens the pop-up, not only its name.

**Better**
- The details of a light open in the same window as the room, and so does the history of the light. The arrow goes back to the room.
- Hold and double tap use the same press handling as Home Assistant's own cards, with the same circle while you hold.

**Changed**
- In the details of a light, the back button of the phone or browser now closes the whole pop-up, as in Home Assistant's own light groups.
- The menu with the three dots is gone from the details of a light. The settings of the light are still there.

## 0.5.0 (2026-12-29)

**New**
- Hold and double tap on the name of the tile can run their own actions, for example start a scene. You find both in the card's settings under **Add interaction**.
- Lights that you hide in Home Assistant no longer get a row in the pop-up. They still belong to the room: the switch and the slider of the room include them.

**Fixed**
- While the Hue Bridge is unavailable, the tile now says so. Before, it showed "is not a Hue room or zone".

**Behind the scenes**
- Every change is now tested automatically in Home Assistant 2026.8, the current version and the next beta.

## 0.4.0 (2026-12-29)

**New**
- Choose the color of the room slider: the gradient, the color of the room or any fixed color.
- A light opened from the pop-up has an arrow back to the room. Swiping down closes both.
- The switch of lights that can't be dimmed has the light icons of Home Assistant.

**Fixed**
- The percentage above the top slider of the pop-up is no longer cut off.

## 0.3.0 (2026-12-29)

**New**
- The room slider shows the colors of all lights that are on.
- Choose the position of the slider: next to the name, below it, or no slider.

## 0.2.0 (2026-12-29)

**New**
- German, French, Spanish, Italian and Dutch.
- The name can combine entity, device, area and floor name, as on Home Assistant's own tiles.

**Better**
- If a Home Assistant update removes the slider or the switch that the card uses, plain browser controls take their place.

## 0.1.0 (2026-12-29)

The first version: a tile for a Hue room with a switch and a brightness slider, and a pop-up with its scenes and lights.
