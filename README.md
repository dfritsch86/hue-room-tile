# Hue Room Tile

Two Home Assistant dashboard cards for a Philips Hue room or zone, in the look of Home Assistant's own tiles.

- **`custom:hue-room-tile`**: one row with the room's name, how many lights are on, and a brightness slider. A tap on the name opens the whole room in Home Assistant's own dialog.
- **`custom:hue-room-lights`**: what that dialog shows, as a card of its own: the room's brightness, its scenes and every light.

Both only need the Hue room entity. Its lights and scenes come from Hue, so there is nothing to include or exclude. No other custom card is needed.

## Installation

In Home Assistant, open **Settings > Marketplace**, choose **Add from link** and enter `https://github.com/dfritsch86/hue-room-tile`. Then install **Hue Room Tile** and reload the page.

## Usage

```yaml
type: custom:hue-room-tile
entity: light.bedroom
name: Bedroom           # optional
icon: mdi:bed           # optional
```

Add a `tap_action` to do something else on a tap on the name.

```yaml
type: custom:hue-room-lights
entity: light.bedroom
name: All lights        # optional
icon: mdi:bed           # optional
```

`entity` is the light that the Hue integration creates for a room or zone. It has the attribute `is_hue_group: true`.

## How it behaves

- **Icon**: switches the room or the light on or off. Hue restores the last color and brightness of each light.
- **Name**: opens the room's dialog (small card) or the light's details.
- **Room slider**: only changes lights that are on and keeps their proportions. If no light is on, it switches on the whole room at that brightness.
- **Scenes**: the active scene, as reported by Hue, takes the color of the room. An icon set for the scene in Home Assistant replaces the palette.

The dialog, the slider and the switch are Home Assistant's own elements. They are not an official interface for custom cards, so an update of Home Assistant can require an update of this card.

Tested with Home Assistant 2026.12 and a Hue bridge that uses the V2 API.

## License

MIT
