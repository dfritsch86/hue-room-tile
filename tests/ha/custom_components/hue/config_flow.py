"""Adds the pretend lights without asking anything."""

from homeassistant.config_entries import ConfigFlow


class PretendHueFlow(ConfigFlow, domain="hue"):
    async def async_step_user(self, user_input=None):
        return self.async_create_entry(title="Pretend Hue", data={})
