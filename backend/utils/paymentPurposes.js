// Every payment purpose, registered with the shared checkout (#78) when the server starts, so a
// gateway callback (even an IPN arriving after a restart) always finds what to do once a payment
// is paid. Add one require per feature that takes money:
//
//   require("./contributionPayments");   // cash contributions (#97)
//   require("./subscriptionPayments");   // plans (#80)
//   require("./bookingDepositPayments"); // booking deposits (Module 3)
//
// Each of those files calls checkout.registerPurpose(purpose, { onPaid, returnPath }).
