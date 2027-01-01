# Hue Room Tile

Control a Philips Hue room from one small tile that looks like it belongs to Home Assistant. Switch the room on or off, dim it, and tap its name for a pop-up with the scenes and every light. Pick the room and you are done: its lights and scenes come from Hue.

**Made for one specific integration:** this card only works with Philips Hue lights that are connected through a Hue Bridge and Home Assistant's own [**Philips Hue** integration](https://www.home-assistant.io/integrations/hue/). Hue lights that are connected in another way, such as Zigbee2MQTT, ZHA or Matter, do not work with it.

<img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/demo.gif" width="309" alt="Dimming a room with the tile, opening the pop-up, starting a scene, dimming a light in its details, and making the room warmer and colder white">

| Light | Dark |
| --- | --- |
| ![The pop-up with scenes and lights](https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/popup-light.png) | ![The pop-up in dark mode](https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/popup-dark.png) |

- Follows your theme, in light and dark mode
- Dims only the lights that are on, and keeps their proportions
- Shows the colors of all lights that are on, right in the slider
- Shows which scene is active
- Makes the whole room warmer or colder white
- Lets dynamic scenes move, at the speed you like
- Set up in the visual editor, no YAML needed
- Needs no other custom card

## Requirements

- Home Assistant 2026.9 or newer (tested with 2026.12)
- The [Philips Hue integration](https://www.home-assistant.io/integrations/hue/) with a bridge that uses the V2 API

## Installation

[![Open this repository in your Home Assistant.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=dfritsch86&repository=hue-room-tile&category=plugin)

Or by hand: open **Settings > Marketplace**, choose **Add from link** and enter `https://github.com/dfritsch86/hue-room-tile`. Then install **Hue Room Tile** and reload the page.

## Usage

Add a card to your dashboard, choose **Hue Room Tile** and pick a room or zone. In YAML:

```yaml
type: custom:hue-room-tile
entity: light.living_room
```

| Option | Description |
| --- | --- |
| `entity` | **Required.** The light that the Hue integration creates for a room or zone |
| `name` | A text, or a combination of entity, device, area and floor name |
| `icon` | An icon instead of the room's own |
| `state_content` | What the tile says below the name, one or a list of: `state`, `lights_on`, `brightness`, `active_scene`, `moving`, `color_temp_kelvin`, `last_changed`, or an attribute of the light (default: `lights_on` and `brightness`) |
| `hide_state` | `true` leaves only the name |
| `features` | The controls on the tile, see [Features](#features) (default: the brightness slider next to the name) |
| `features_position` | `bottom`: all below the name. `inline`: the first one next to the name, the others below, in two columns if there are several. Without `features`, the slider is `inline`; with them, the default is `bottom` |
| `turn_on_scene` | A scene to start when the icon switches the room on, instead of all lights (default: none) |
| `scenes_style` | The scenes in the pop-up: `tiles` (default) for round tiles, or `dropdown` for a menu in one line |
| `start_dynamic` | `true`: a dynamic scene that you choose on the card starts moving right away (default: `false`) |
| `hide_dynamic` | `true`: the pop-up has no controls for dynamic scenes (default: `false`) |
| `slider_color` | `gradient` (default): the colors of all lights that are on. `state`: one color, that of the room. Or a color such as `teal` or `#8855ff` |
| `tap_action` | An [action](https://www.home-assistant.io/dashboards/actions/) for a tap on the name, instead of the pop-up |
| `icon_tap_action` | An action for a tap on the icon, instead of switching the room. `none` leaves the icon without a reaction |
| `hold_action`, `icon_hold_action` | An action for holding the name or the icon (default: none) |
| `double_tap_action`, `icon_double_tap_action` | An action for a double tap on the name or the icon (default: none). With it, a single tap reacts a moment later |

### Features

Add them in the card's settings with **Add feature**, as on Home Assistant's own tile, and drag them into the order you like:

<img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/add-feature.png" width="412" alt="The section Features in the settings of the card, with the button Add feature">

- **Room brightness** (`custom:hue-room-brightness`): the slider
- **Scenes of the room** (`custom:hue-room-scenes`): a drop-down menu. It always shows the active scene, also if it was started somewhere else

<img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/scenes.png" width="412" alt="A tile with the slider and the scene menu, and a narrow one with only the scene menu">

```yaml
type: custom:hue-room-tile
entity: light.living_room
features_position: inline
features:
  - type: custom:hue-room-brightness
  - type: custom:hue-room-scenes
```

With `features: []` the tile has none. Both features also work on Home Assistant's own tile card, for a light that is a Hue room or zone.

The options `show` and `slider_position` of version 0.9 and older keep working. Changing the features in the card's settings replaces them.

### Hold and double tap

For example, start your favorite scene by holding the name:

```yaml
type: custom:hue-room-tile
entity: light.living_room
hold_action:
  action: perform-action
  perform_action: scene.turn_on
  target:
    entity_id: scene.living_room_relax
```

## Open from a badge or notification

Under **Content → Deep link**, enter a unique name such as `lights` (YAML option `deep_link: lights`). Add `#lights` to the URL of the view containing the tile, for example `/dashboard-home/room#lights`. Use that path as the badge’s navigation path or the notification’s destination. The tile opens its dialog once and removes the fragment. Leave the field empty to disable this behavior.

## The pop-up

The header shows the active scene or whether the room is on, how many lights are on and their average brightness. Long titles shrink to 14 px before wrapping to a second line. Any further text ends with an ellipsis. Use the full-width slider to adjust brightness. Tap the room icon to switch the room, including your configured turn-on scene. Tap the header text to open room details.

- **Details**: tap the name of a row for Home Assistant's own details of that light. The arrow goes back to the room. Swiping down or the back button closes everything.
- **Scenes**: the active scene, as reported by Hue, takes the color of the room. An icon set for the scene in Home Assistant replaces the palette. The menu on the tile says "Scenes" while none is active.

  <img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/scene-menu.png" width="384" alt="The scenes in the pop-up as a drop-down menu, with scenes_style set to dropdown">

- **Dynamic scene** (below the scenes): unfold it to let the active scene move through its colors, and to set the speed. Hue saves the speed in the scene, so it also changes in the Hue app. Moving and changing the speed start the scene again, which undoes changes to its lights. It is greyed out while no scene or one that is not dynamic is active, and so is the speed while the scene stands still. Rooms without dynamic scenes do not have it, and `hide_dynamic` removes it.

  <img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/dynamic-scene.png" width="384" alt="The unfolded section Dynamic scene with movement and speed">

- **Color temperature** (above the individual lights): unfold it for a slider from warm to cold white, for the lights that are on. It covers the whites that all lights of the room can show. Lights that show a color become white. If no light is on, it switches on all lights that can show whites. The row and slider show the average color temperature of the lights that are white now. Rooms without such lights do not have it.

  <img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/color-temperature.png" width="384" alt="The unfolded section Color temperature with its slider">

- **Hiding a light or scene**: turn off **Visible** in its settings in Home Assistant, and it disappears from the pop-up. A hidden light still belongs to the room, so the room's switch and slider include it.

### The content of the pop-up as a card

**Hue Room Lights** shows what the pop-up shows directly on the dashboard, for example on a wall tablet. It takes `entity`, `name`, `icon`, `slider_color`, `turn_on_scene`, `scenes_style`, `start_dynamic` and `hide_dynamic`.

<img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/lights-card.png" width="412" alt="The card with all lights, scenes and each light of the room">

```yaml
type: custom:hue-room-lights
entity: light.living_room
```

### Open it from elsewhere

Any badge or card on the same page can open the pop-up. For example, a badge of the room:

```yaml
type: entity
entity: light.living_room
tap_action:
  action: fire-dom-event
  hue_room_tile:
    entity: light.living_room
```

The Hue Room Tile of that room must be on the same page of the dashboard.

## How it behaves

- **Icon**: switches the room or the light on or off. Hue restores the last color and brightness of each light. Switching on a room switches on all of its lights, also those that a scene had left off. With `turn_on_scene`, it starts that scene instead, and only the lights of the scene come on.
- **Look of the icon**: as on Home Assistant's own tiles, it is crossed out while the light or room is off, unless you have set an icon.
- **Room slider**: only changes lights that are on. If no light is on, it switches on the whole room at that brightness. By default, its gradient has the colors of the lights that are on, sorted like a rainbow. `slider_color` changes that, here and for "All lights" in the pop-up. The icon and the single lights keep their own color.

  <img src="https://raw.githubusercontent.com/dfritsch86/hue-room-tile/main/images/slider-colors.png" width="412" alt="Three tiles with the slider colors gradient, state and teal">

- **Languages**: English, Dutch, French, German, Italian and Spanish. Other languages show the texts of the card in English.

The card is built from Home Assistant's own elements: the icon, the name, the slider, the switch, the drop-down menu, the features and the pop-up. That is why it looks and reacts like the tile card and follows your theme. They are not an official interface for custom cards, so an update of Home Assistant can require an update of this card.

Every change is tested automatically in several versions of Home Assistant, see [tests](https://github.com/dfritsch86/hue-room-tile/tree/main/tests). The [changelog](https://github.com/dfritsch86/hue-room-tile/blob/main/CHANGELOG.md) lists what is new.

Something not working? Please [open an issue](https://github.com/dfritsch86/hue-room-tile/issues).

## License

MIT. This project is not connected with Philips Hue or Signify.
