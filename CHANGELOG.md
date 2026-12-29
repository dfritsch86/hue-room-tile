# Changelog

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
