// Who gets Telegram reminders (#86), asked through the shared plan check (#76):
// hasBenefit(user, "telegramReminders").
//
// Decision #91 (Option A): coordinators, collectors and donors get Telegram reminders free;
// hosts need a paid plan (Plus or above). The rule itself lives in utils/planLimits.js.
const { hasBenefit, FREE_BENEFITS_BY_ROLE } = require("./planLimits");

const FREE_ROLES = Object.freeze(
  Object.keys(FREE_BENEFITS_BY_ROLE).filter((role) => FREE_BENEFITS_BY_ROLE[role].includes("telegramReminders"))
);

// Resolves to true when the user may get Telegram reminders.
async function hasTelegramReminders(user) {
  if (!user) return false;
  return hasBenefit(user, "telegramReminders");
}

module.exports = { hasTelegramReminders, FREE_ROLES };
