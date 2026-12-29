"""What all pretend entities share."""

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from . import DOMAIN, UPDATED


class PretendEntity:
    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, home, key):
        self.home = home
        self.key = key
        self.room = home.rooms[key]
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, key)}, name=self.room["name"], model=self.room["model"], manufacturer="Pretend"
        )

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(self.hass, UPDATED, self.async_write_ha_state))
