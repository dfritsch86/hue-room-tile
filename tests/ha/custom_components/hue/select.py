"""The active scene of a pretend room."""

from homeassistant.components.select import SelectEntity

from .entity import PretendEntity


async def async_setup_entry(hass, entry, async_add_entities):
    home = entry.runtime_data
    async_add_entities(PretendSelect(home, key) for key, room in home.rooms.items() if room["scenes"])


class PretendSelect(PretendEntity, SelectEntity):
    _attr_name = "Scene"

    def __init__(self, home, key):
        super().__init__(home, key)
        self._attr_unique_id = f"{key}_scene"
        self._attr_options = list(self.room["scenes"])
        self.entity_id = f"select.{key}_scene"

    @property
    def current_option(self):
        return self.room.get("active")
