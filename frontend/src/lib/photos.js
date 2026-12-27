// The photos the pages use, by where they go (files in frontend/public/images). Each place lists
// its photos in order: when a file is missing or fails to load, the next one is tried, and in the
// end the page shows its drawing instead, so a photo can be added later just by saving the file.
//
// Where they came from:
//   venue.webp, alpona.webp, pitha-utsob.webp      made with AI (venue.webp: "Made with Google AI")
//   gaye-holud.webp, office-buffet.webp, event-decoration.webp, caterer.webp, restaurant.webp,
//   food-donation.webp, packed-lunch.webp           added by the team; source not recorded
//   Free from Unsplash (Unsplash License), to download by hand from the photo page:
//     biryani-tray.jpg      https://unsplash.com/photos/a-tray-of-food-u8oFTbtcTQM (Umair Ali Asad)
//     birthday-candles.jpg  https://unsplash.com/photos/a-birthday-cake-with-lit-candles-on-a-table-XpdGn1cb6Sc (BenMoses M)
//     iftar-dates.jpg       https://unsplash.com/photos/dates-in-a-woven-basket-with-arabic-coffee-pot-URncnSvN6Kw (L Photography)

const img = (name) => `/images/${name}`

// The event page's banner photo, by kind of event.
export const EVENT_PHOTOS = {
  wedding: [img('gaye-holud.webp')],
  birthday: [img('birthday-candles.jpg')],
  religious: [img('iftar-dates.jpg')],
  corporate: [img('office-buffet.webp')],
  community: [img('pitha-utsob.webp')],
  other: [img('event-decoration.webp')],
}

// A vendor card's picture when the vendor hasn't added a photo of their own (marked "Example").
export const VENDOR_PHOTOS = {
  venue: img('venue.webp'),
  caterer: img('caterer.webp'),
  restaurant: img('restaurant.webp'),
  event_planner: img('event-decoration.webp'),
}

export const PAGE_PHOTOS = {
  login: [img('biryani-tray.jpg'), img('pitha-utsob.webp')],
  foodPost: [img('packed-lunch.webp')],
  impact: [img('food-donation.webp')],
  alpona: [img('alpona.webp')],
}
