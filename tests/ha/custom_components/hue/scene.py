"""Pretend scenes."""

import voluptuous as vol

from homeassistant.components.scene import Scene
from homeassistant.helpers import config_validation as cv, entity_platform
from homeassistant.util import slugify

from .entity import PretendEntity


async def async_setup_entry(hass, entry, async_add_entities):
    home = entry.runtime_data
    async_add_entities(PretendScene(home, key, name) for key, room in home.rooms.items() for name in room["scenes"])
    entity_platform.async_get_current_platform().async_register_entity_service(
        "activate_scene",
        {vol.Optional("dynamic"): cv.boolean, vol.Optional("speed"): vol.All(vol.Coerce(int), vol.Range(0, 100))},
        "async_activate",
    )


class PretendScene(PretendEntity, Scene):
    def __init__(self, home, key, name):
        super().__init__(home, key)
        self._attr_name = name
        self._attr_unique_id = f"{key}_{name}"
        self.entity_id = f"scene.{key}_{slugify(name)}"

    @property
    def extra_state_attributes(self):
        return {"group_name": self.room["name"], "group_type": self.room["model"].lower(), "name": self._attr_name,
                "speed": self.room["speeds"].get(self._attr_name, 0.603), "is_dynamic": self._attr_name in self.room["dynamic"]}

    async def async_activate(self, **kwargs):
        wanted = self.room["scenes"][self._attr_name]
        for name, light in self.room["lights"].items():
            light["on"] = name in wanted
            if name in wanted:
                light["level"], light["color"] = wanted[name]
                light["kelvin"] = None
        if "speed" in kwargs:
            self.room["speeds"][self._attr_name] = kwargs["speed"] / 100
        self.room["active"] = self._attr_name
        self.room["moving"] = kwargs.get("dynamic", False)
        self.home.updated()
