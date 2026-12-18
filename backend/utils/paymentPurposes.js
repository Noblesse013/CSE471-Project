// Every payment purpose, registered with the shared checkout (#78) when the server starts, so a
// gateway callback (even an IPN arriving after a restart) always finds what to do once a payment
// is paid. One require per feature that takes money; each file calls
// checkout.registerPurpose(purpose, { onPaid, returnPath }).
require("./bookingDepositPayments"); // booking deposits (#101)
require("./contributionPayments"); // cash and sponsorship contributions (#97)
require("./subscriptionPayments"); // plans (#80)
