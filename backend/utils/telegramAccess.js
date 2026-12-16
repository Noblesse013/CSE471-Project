// Temporary stand-in for the shared plan check (#76). The real helper will be:
//
//   const { hasBenefit } = require("./planLimits");
//   hasBenefit(user, "telegramReminders")
//
// Decision #91 (Option A): coordinators, collectors and donors get Telegram reminders free;
// hosts need a paid plan. Until #76 lands there is no plan data, so hosts are treated as not
// covered. Swap this module for the real hasBenefit call when #76 merges.
const FREE_ROLES = ["coordinator", "collector", "donor"];

function hasTelegramReminders(user) {
  return Boolean(user && FREE_ROLES.includes(user.role));
}

module.exports = { hasTelegramReminders, FREE_ROLES };
