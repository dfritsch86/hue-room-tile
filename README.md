# Hue Room Tile

Two Home Assistant dashboard cards for a Philips Hue room or zone, in the look of Home Assistant's own tiles.

- **`custom:hue-room-tile`**: one row with the room's name, how many lights are on, and a brightness slider.
- **`custom:hue-room-lights`**: the whole room with its brightness, its scenes and every light. Made for a pop-up, but works anywhere.

Both only need the Hue room entity. Its lights and scenes come from Hue, so there is nothing to include or exclude.

## Installation

In Home Assistant, open **Settings > Marketplace**, choose **Add from link** and enter `https://github.com/dfritsch86/hue-room-tile`. Then install **Hue Room Tile** and reload the page.

## Usage

```yaml
type: custom:hue-room-tile
entity: light.bedroom
name: Bedroom           # optional
icon: mdi:bed           # optional
tap_action:             # optional, default: more-info
  action: navigate
  navigation_path: '#bedroom-lights'
```

```yaml
type: custom:hue-room-lights
entity: light.bedroom
name: All lights        # optional
icon: mdi:bed           # optional
```

`entity` is the light that the Hue integration creates for a room or zone. It has the attribute `is_hue_group: true`.

With [Bubble Card](https://github.com/Clooos/Bubble-Card), the small card can open the big one in a pop-up:

```yaml
type: custom:bubble-card
card_type: pop-up
hash: '#bedroom-lights'
name: Lights
cards:
  - type: custom:hue-room-lights
    entity: light.bedroom
```

## How it behaves

- **Icon**: switches the room or the light on or off. Hue restores the last color and brightness of each light.
- **Name**: runs the tap action (small card) or opens the light's details.
- **Room slider**: only changes lights that are on and keeps their proportions. If no light is on, it switches on the whole room at that brightness.
- **Scenes**: the active scene, as reported by Hue, takes the color of the room. An icon set for the scene in Home Assistant replaces the palette.

Tested with Home Assistant 2026.12 and a Hue bridge that uses the V2 API.

## License

MIT
