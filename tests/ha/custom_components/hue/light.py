"""Pretend rooms and lights."""

from homeassistant.components.light import ColorMode, LightEntity
from homeassistant.helpers.device_registry import DeviceInfo

from . import DOMAIN
from .entity import PretendEntity


async def async_setup_entry(hass, entry, async_add_entities):
    home = entry.runtime_data
    for key, room in home.rooms.items():
        lights = [PretendLight(home, key, name) for name in room["lights"]]
        async_add_entities([*lights, PretendGroup(home, key, lights)])


class Base(PretendEntity, LightEntity):
    _attr_name = None

    def set(self, light, kwargs):
        light["on"] = True
        if "brightness" in kwargs:
            light["level"] = max(1, round(kwargs["brightness"] / 2.55))
        if "rgb_color" in kwargs:
            light["color"] = kwargs["rgb_color"]


class PretendLight(Base):
    def __init__(self, home, key, name):
        super().__init__(home, key)
        self.light = self.room["lights"][name]
        self.entity_id = f"light.{name}"
        self._attr_unique_id = name
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, name)}, name=self.light["name"], model="Lamp")
        self._attr_entity_registry_visible_default = not self.light.get("hidden")
        mode = ColorMode.RGB if self.light.get("dimmable", True) else ColorMode.ONOFF
        self._attr_color_mode = mode
        self._attr_supported_color_modes = {mode}

    @property
    def available(self):
        return self.light.get("available", True)

    @property
    def is_on(self):
        return self.light["on"]

    @property
    def brightness(self):
        return round(self.light["level"] * 2.55)

    @property
    def rgb_color(self):
        return self.light["color"]

    async def async_turn_on(self, **kwargs):
        self.set(self.light, kwargs)
        self.room["active"] = None
        self.home.updated()

    async def async_turn_off(self, **kwargs):
        self.light["on"] = False
        self.room["active"] = None
        self.home.updated()


class PretendGroup(Base):
    _attr_color_mode = ColorMode.RGB
    _attr_supported_color_modes = {ColorMode.RGB}

    def __init__(self, home, key, lights):
        super().__init__(home, key)
        self.lights = lights
        self.entity_id = f"light.{key}"
        self._attr_unique_id = f"{key}_group"
        self._attr_icon = self.room.get("icon")

    @property
    def lit(self):
        return [light for light in self.room["lights"].values() if light["on"] and light.get("available", True)]

    @property
    def available(self):
        return any(light.get("available", True) for light in self.room["lights"].values())

    @property
    def is_on(self):
        return bool(self.lit)

    @property
    def brightness(self):
        levels = [light["level"] for light in self.lit if light.get("dimmable", True)]
        return round(sum(levels) / len(levels) * 2.55) if levels else None

    @property
    def rgb_color(self):
        colors = [light["color"] for light in self.lit if light.get("dimmable", True)]
        return tuple(round(sum(c[i] for c in colors) / len(colors)) for i in range(3)) if colors else None

    @property
    def extra_state_attributes(self):
        return {
            "is_hue_group": True,
            "hue_type": self.room["model"].lower(),
            "hue_scenes": list(self.room["scenes"]),
            "lights": [light["name"] for light in self.room["lights"].values()],
            "entity_id": [light.entity_id for light in self.lights],
        }

    async def async_turn_on(self, **kwargs):
        for light in self.room["lights"].values():
            self.set(light, kwargs)
        self.room["active"] = None
        self.home.updated()

    async def async_turn_off(self, **kwargs):
        for light in self.room["lights"].values():
            light["on"] = False
        self.room["active"] = None
        self.home.updated()
