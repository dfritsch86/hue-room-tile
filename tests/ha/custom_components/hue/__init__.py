"""Pretend Hue rooms for the tests, with the entities and attributes of the real integration.

The service hue.reset puts all lights back to the state below.
"""

import copy

from homeassistant.helpers.dispatcher import async_dispatcher_send

DOMAIN = "hue"
UPDATED = "pretend_hue_updated"
PLATFORMS = ["light", "scene", "select"]

ORANGE, PURPLE, RED = (255, 147, 60), (214, 110, 255), (255, 104, 110)
BLUE, CYAN, WHITE = (70, 90, 255), (60, 200, 235), (255, 214, 170)


def light(name, on=False, level=100, color=WHITE, **more):
    return {"name": name, "on": on, "level": level, "color": color, "kelvin": None, **more}


# A scene: level and color of each light that it switches on. All others go off.
ROOMS = {
    "living_room": {
        "name": "Living room",
        "model": "Room",
        "icon": "mdi:sofa",
        "active": "Sunset",
        "dynamic": ("Movie night", "Sunset"),
        "lights": {
            "ceiling_1": light("Ceiling 1", whites=(1000, 20000)),
            "ceiling_2": light("Ceiling 2", whites=(2000, 6535)),
            "floor_lamp": light("Floor lamp", True, 80, ORANGE, whites=(2000, 6535)),
            "shelf": light("Shelf", True, 47, PURPLE, whites=(2000, 6535)),
            "sofa_lamp": light("Sofa lamp", True, 60, RED, whites=(2200, 6500)),
            "window_plug": light("Window plug", True, dimmable=False),
        },
        "scenes": {
            "Bright": {n: (100, WHITE) for n in ("ceiling_1", "ceiling_2", "floor_lamp", "shelf", "sofa_lamp")},
            "Movie night": {"floor_lamp": (25, BLUE), "shelf": (40, PURPLE), "sofa_lamp": (15, CYAN)},
            "Relax": {n: (55, WHITE) for n in ("floor_lamp", "shelf", "sofa_lamp")},
            "Sunset": {"floor_lamp": (80, ORANGE), "shelf": (47, PURPLE), "sofa_lamp": (60, RED)},
        },
    },
    # No scenes, and a light that is hidden in Home Assistant.
    "study": {
        "name": "Study",
        "model": "Room",
        "lights": {
            "desk": light("Desk", True, 40, WHITE),
            "status_light": light("Status light", True, 80, BLUE, hidden=True),
        },
        "scenes": {},
    },
    # Many scenes, long names, and a light without power.
    "upstairs": {
        "name": "Upstairs hallway, stairs and the small landing",
        "model": "Zone",
        "lights": {
            "stairs": light("Lamp at the very top of the old wooden stairs", True, 50, ORANGE),
            "landing": light("Landing", available=False),
        },
        "scenes": {f"Scene number {n}": {"stairs": (n * 5, ORANGE)} for n in range(1, 21)},
    },
    # Nothing here has power.
    "cellar": {
        "name": "Cellar",
        "model": "Room",
        "lights": {"cellar_1": light("Cellar 1", available=False), "cellar_2": light("Cellar 2", available=False)},
        "scenes": {},
    },
}


class Home:
    """The state of all rooms."""

    def __init__(self, hass):
        self.hass = hass
        self.rooms = copy.deepcopy(ROOMS)
        for room in self.rooms.values():
            room.update(self.start(room))

    @staticmethod
    def start(room):
        return {"active": room.get("active"), "dynamic": room.get("dynamic", ()), "moving": False, "speeds": {}}

    def reset(self):
        for key, room in copy.deepcopy(ROOMS).items():
            for name, state in room["lights"].items():
                self.rooms[key]["lights"][name].update(state)
            self.rooms[key].update(self.start(room))
        self.updated()

    def updated(self):
        async_dispatcher_send(self.hass, UPDATED)


async def async_setup_entry(hass, entry):
    home = entry.runtime_data = Home(hass)

    async def reset(call):
        home.reset()

    hass.services.async_register(DOMAIN, "reset", reset)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
