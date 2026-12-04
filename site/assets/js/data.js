/* Clean Force: services, prices and areas. Prices in MVR, 25 Nov 2026: sofa from the client's flyer, deep, move, monthly
   and office at market price (Cleenmark). Price 0 = not priced yet: the site says "Ask for a price" and staff can set it
   in the admin. h = hours; sofa and office hours are placeholders. `old` sizes only name past bookings. */
window.CF_DATA = {
  phone: '7800016',
  phoneIntl: '9607800016',
  bank: { name: 'Bank of Maldives', account: '7730000123456', holder: 'Clean Force Pvt Ltd' },

  areas: [
    { id: 'male', name: 'Malé', img: 'assets/img/area-male.jpg' },
    { id: 'hulhumale', name: 'Hulhumalé', img: 'assets/img/area-hulhumale.jpg' },
    { id: 'hulhumale2', name: 'Hulhumalé Phase 2', img: 'assets/img/area-phase2.jpg' },
    { id: 'vilimale', name: 'Vilimalé', img: 'assets/img/area-vilimale.jpg' }
  ],

  services: [
    { id: 'home', name: 'Home cleaning', short: 'Regular clean, every room', incl: ['Every room dusted and mopped', 'Kitchen and bathroom wiped down', 'Beds made, bins out'], unit: 'Flat size', img: 'assets/img/living-after.jpg',
      options: [ { id: '1br', name: '1 bedroom', price: 0, h: [2, 3] }, { id: '2br', name: '2 bedrooms', price: 0, h: [3, 4] }, { id: '3br', name: '3 bedrooms', price: 0, h: [4, 5] } ] },
    { id: 'deep', name: 'Deep cleaning', short: 'Top to bottom, inside and out', incl: ['Inside cupboards and appliances', 'Grease, scale and mould off', 'Fans, doors and skirting'], unit: 'Flat size', img: 'assets/img/kitchen-after.jpg',
      options: [ { id: '1br', name: '1 bedroom', price: 700, h: [2, 3] }, { id: '2br', name: '2 bedrooms', price: 1100, h: [3, 4] }, { id: '3br', name: '3 bedrooms', price: 1400, h: [4, 5] } ] },
    { id: 'move', name: 'Move in / move out', short: 'Empty flat, handover ready', incl: ['Empty flat, top to bottom', 'Inside every cupboard', 'Ready for the handover'], unit: 'Flat size', img: 'assets/img/bedroom-after.jpg',
      options: [ { id: '1br', name: '1 bedroom', price: 700, h: [2, 3] }, { id: '2br', name: '2 bedrooms', price: 1100, h: [3, 4] }, { id: '3br', name: '3 bedrooms', price: 1400, h: [4, 5] } ] },
    { id: 'sofa', name: 'Sofa cleaning', short: 'Shampoo and stain removal', incl: ['Shampoo and extraction', 'Stain treatment', 'Fabric safe products'], unit: 'Seats', img: 'assets/img/sofa-after.jpg',
      options: [ { id: '3s', name: '3 seats', price: 700, h: 1.5 }, { id: '4s', name: '4 seats', price: 900, h: 2 }, { id: '5s', name: '5 seats', price: 1150, h: 2 }, { id: '6s', name: '6 seats', price: 1400, h: 2.5 }, { id: '7s', name: '7 seats', price: 1650, h: 3 }, { id: '8s', name: '8 seats', price: 1900, h: 3.5 } ] },
    // Mattress and rugs: one service, the kind (mattress or rug) picks which sizes show. Prices from the client, 28 Nov 2026
    { id: 'mattress', name: 'Mattress and rug cleaning', label: 'Mattress & rugs', short: 'Allergen-free. Stain-free. Rest deep.', incl: ['Deep extraction clean', 'Dust mites and allergens lifted out', 'Stains treated'], unit: 'Size', img: 'assets/img/bedroom-after.jpg',
      kindsLabel: 'Mattress or rug', kinds: [ { id: 'mattress', name: 'Mattress', unit: 'Mattress size', options: ['m1', 'm2', 'm3', 'm4'] }, { id: 'rug', name: 'Rug', unit: 'Rug size', options: ['g1', 'g2', 'g3'] } ],
      options: [ { id: 'm1', name: 'Single mattress', price: 500, h: 1 }, { id: 'm2', name: 'Double mattress', price: 650, h: 1 }, { id: 'm3', name: 'Queen mattress', price: 800, h: 1.5 }, { id: 'm4', name: 'King mattress', price: 1000, h: 1.5 },
        { id: 'g1', name: 'Regular rug', price: 700, h: 1 }, { id: 'g2', name: 'Medium rug', price: 900, h: 1.5 }, { id: 'g3', name: 'Large rug', price: 1100, h: 2 } ] },
    { id: 'bath', name: 'Bathroom and kitchen', short: 'Scale, grease and mould', incl: ['Scale and mould removed', 'Grout and taps polished', 'Hob and hood degreased'], unit: 'Rooms', img: 'assets/img/bathroom-after.jpg',
      options: [ { id: 'b1', name: '1 bathroom', price: 0, h: 1 }, { id: 'bk', name: 'Kitchen', price: 0, h: 1.5 }, { id: 'b2k', name: '2 bathrooms + kitchen', price: 0, h: 3 } ] },
    { id: 'monthly', name: 'Monthly plan', short: '4 visits a month', incl: ['Four visits a month', 'Same time every week', 'Pay once a month'], unit: 'Rooms', img: 'assets/img/crew-mop.jpg', monthly: true,
      options: [ { id: '1br', name: '1 room', price: 1000, h: [2, 3] }, { id: '2br', name: '2 rooms', price: 2000, h: [3, 4] }, { id: '3br', name: '3 rooms', price: 2500, h: [4, 5] } ] },
    // Businesses: one service, priced by floor area; the kind of place (office, restaurant, commercial space) is asked when booking
    { id: 'office', name: 'Business cleaning', label: 'Businesses', short: 'Offices, restaurants and commercial spaces', incl: ['Offices, restaurants and shops', 'Before you open or after you close', 'Monthly invoice if regular'], unit: 'Size in sq ft', img: 'assets/img/office.jpg',
      kindsLabel: 'Type of business', kinds: [ { id: 'office', name: 'Office' }, { id: 'restaurant', name: 'Restaurant' }, { id: 'commercial', name: 'Commercial space' } ],
      options: [ { id: 'r1', name: 'Up to 500 sq ft', price: 600, h: 2 }, { id: 'r2', name: '500 to 1,000 sq ft', price: 1000, h: 3 }, { id: 'r3', name: '1,000 to 1,500 sq ft', price: 1300, h: 4 }, { id: 'r4', name: '1,500 to 2,000 sq ft', price: 1500, h: [4, 5] }, { id: 'r5', name: 'Over 2,000 sq ft', price: 0, h: [5, 6] } ],
      old: [ { id: 'o1', name: 'Up to 2 rooms', price: 600, h: 2 }, { id: 'o3', name: '3 to 4 rooms', price: 1100, h: 2 }, { id: 'o5', name: '5 rooms or more', price: 1600, h: 2 } ] },
    // AC service (from Dec 2026, prices from the client's flyer). Prices are per AC unit; more units go in the note
    { id: 'ac', name: 'AC service', short: 'Service, repair and installation', incl: ['Price per AC unit', 'Skilled AC technicians', 'Homes and offices'], unit: 'What do you need', img: 'assets/img/ac-service.jpg',
      options: [ { id: 'a1', name: 'Full service', price: 800, h: 1.5 }, { id: 'a2', name: 'Indoor unit service', price: 600, h: 1 }, { id: 'a3', name: 'Gas filling, half', price: 400, h: 1 }, { id: 'a4', name: 'Gas filling, full', price: 800, h: 1 },
        { id: 'a5', name: 'Water leakage fixing', price: 300, h: 1 }, { id: 'a6', name: 'Installation', price: 800, h: [2, 3] }, { id: 'a7', name: 'Relocation', price: 1000, h: [3, 4] } ] }
  ],

  // extras: `for` limits one to some services, `per` means it is counted (one entry in addons per chair)
  addons: [ { id: 'chair', name: 'Dining chair', price: 100, per: true, for: ['sofa'] } ],
  oldAddons: [
    { id: 'fridge', name: 'Inside fridge', price: 100 },
    { id: 'windows', name: 'Windows, inside', price: 150 },
    { id: 'balcony', name: 'Balcony', price: 100 },
    { id: 'ac', name: 'AC filter wash', price: 150 }
  ],

  slots: ['09:00', '11:00', '14:00', '16:00', '19:00'], // the start times a customer can pick
  slotHours: 2,        // only for a time shown without a clean (old bookings, emails before 3 Dec 2026)
  // Booking clashes (client, 3 Dec 2026): a job keeps its crew for its minutes and then this gap; a time is free only while a crew is.
  // A size's minutes are its most hours (h) unless the office changes them in the admin (Prices). The database holds the same
  // (service_options.minutes, settings.gap_minutes; 20261203140000_durations.sql): change both together.
  gap: 60,
  defaultMinutes: 180, // times shown before a clean is picked (schedule page, home) are free for at least a 1 room clean
  fridayFrom: '24:00', // closed on Fridays (client, 2 Dec 2026); a time such as '14:00' would open Fridays from then
  bookAhead: 30,       // days ahead a customer can book online

  teams: [{ id: 'A', name: 'Crew 1', members: '', active: true }], // the first load only; crews are managed in the admin

  // What each service includes and leaves out, shown on the services page and in the booking form.
  // A draft (26 Nov 2026) for Clean Force to confirm.
  scope: {
    home: { inc: ['Dusting of furniture and surfaces we can reach', 'Floors vacuumed and mopped', 'Kitchen counters, sink and hob wiped', 'Outside of cabinets and appliances wiped', 'Toilet, basin, shower and taps cleaned', 'Mirrors and glass', 'Door handles and light switches', 'Beds made, linen changed if you leave it out', 'Bins emptied and rubbish taken out', 'Our own products and equipment'],
      exc: ['Inside cupboards, fridge and oven', 'Limescale, mould and heavy grease (Deep cleaning)', 'Outside windows', 'Laundry and ironing', 'Moving heavy furniture', 'Sofa, mattress and carpet shampoo'],
      extra: 'Inside the fridge or oven, a balcony, an extra bathroom' },
    deep: { inc: ['Everything in Home cleaning', 'Inside kitchen cupboards and drawers', 'Inside the fridge, oven and microwave', 'Grease off the hob, hood and wall tiles', 'Limescale off taps, shower and tiles', 'Mould treated in grout and silicone', 'Doors, frames and skirting boards washed', 'Fans, light fittings and AC grilles dusted', 'Inside windows, frames and tracks', 'Under and behind furniture we can move', 'Our own products and equipment'],
      exc: ['Outside windows', 'Sofa, mattress, carpet and curtain shampoo', 'Inside AC units (servicing)', 'Laundry and ironing', 'Paint marks, cement and building dust', 'Pest control, repairs and plumbing'],
      extra: 'Sofa, mattress or curtain cleaning, a balcony' },
    move: { inc: ['Everything in Deep cleaning, in an empty flat', 'Inside every cupboard, wardrobe and drawer', 'Inside the fridge, oven and microwave if they stay', 'Marks spot cleaned off walls', 'Bathrooms descaled and disinfected', 'Inside windows, frames and tracks', 'Balcony swept and washed', 'Floors scrubbed and mopped', 'Our own products and equipment'],
      exc: ['Taking away furniture or rubbish', 'Painting and repairs', 'Paint marks, cement and building dust', 'Outside windows', 'Pest control'],
      extra: 'Furniture still in the flat, or a clean after building work' },
    sofa: { inc: ['Seats, back and gaps vacuumed', 'Stains treated before the wash', 'Shampoo with a spray extraction machine', 'Arms, back and cushions done by hand', 'Fabric safe products', 'We tell you how long it takes to dry'],
      exc: ['Leather sofas (ask us first)', 'Old ink, dye or bleach marks may not come out fully', 'Moving the sofa to another room', 'Mattresses, carpets and curtains'],
      extra: 'Mattress, carpet or curtain cleaning' },
    bath: { inc: ['Toilet, basin, shower and taps descaled and disinfected', 'Wall tiles and grout scrubbed, mould treated', 'Mirrors and glass shower screens', 'Hob, hood and splashback degreased', 'Kitchen sink and taps descaled', 'Counters and outside of cabinets', 'Floors scrubbed and mopped in these rooms', 'Our own products and equipment'],
      exc: ['Other rooms', 'Inside the fridge, oven and cupboards', 'New grout or silicone', 'Plumbing and repairs'],
      extra: 'Inside the fridge or oven, another bathroom' },
    monthly: { inc: ['Four Home cleaning visits a month', 'A set day and time each week', 'Everything in Home cleaning at every visit', 'Our own products and equipment', 'Pay once a month'],
      exc: ['Deep cleaning work: inside appliances, limescale, mould', 'Outside windows', 'Laundry and ironing', 'Sofa, mattress and carpet shampoo'],
      extra: 'A deep clean now and then, sofa cleaning' },
    mattress: { inc: ['Top, sides and seams vacuumed', 'Stains treated before the wash', 'Deep clean with a spray extraction machine', 'Dust mites, allergens and odours lifted out', 'Fabric safe products, gentle on children and pets', 'We tell you how long it takes to dry'],
      exc: ['Moving heavy beds', 'Old blood, ink or dye marks may not come out fully', 'Bed frames and headboards', 'Pillows and duvets'],
      extra: 'A second mattress, a rug or sofa cleaning' },
    rug: { inc: ['Both sides vacuumed', 'Stains treated before the wash', 'Shampoo and spray extraction', 'Fringes cleaned by hand', 'Fabric safe products', 'We tell you how long it takes to dry'],
      exc: ['Silk and antique hand-knotted rugs (ask us first)', 'Repairs to edges and fringes', 'Fitted wall-to-wall carpet', 'Colour run from old dyes'],
      extra: 'Mattress or sofa cleaning' },
    restaurant: { inc: ['Dining area: tables, chairs and floors', 'Counters, menu stands and glass', 'Kitchen surfaces, sink and hob degreased', 'Outside of fridges and kitchen equipment', 'Toilets and basins cleaned and disinfected', 'Bins emptied, floors scrubbed and mopped', 'Before you open or after you close', 'Our own products and equipment'],
      exc: ['Inside ovens, fryers and extraction ducts', 'Grease traps and drains', 'Washing dishes', 'Pest control', 'Repairs and plumbing'],
      extra: 'Kitchen hood and extraction cleaning, a deep kitchen clean' },
    commercial: { inc: ['Shop floor, aisles and entrance', 'Counters, shelves and display glass', 'Fitting rooms and back rooms', 'Toilets and basins cleaned', 'Glass doors, door handles and switches', 'Bins emptied', 'Before you open or after you close', 'Our own products and equipment'],
      exc: ['Moving stock on shelves', 'Outside windows above the ground floor', 'High ceilings and signage', 'Carpet shampoo', 'Repairs'],
      extra: 'Shop window cleaning, carpet shampoo' },
    ac: { inc: ['Filters, coil and fan cleaned', 'Drain line flushed', 'Indoor unit chemical wash (full and indoor service)', 'Outdoor unit cleaned (full service)', 'Cooling and gas pressure checked', 'Water leaks found and fixed (leakage fixing)', 'Covers to keep your room clean', 'Our own tools and chemicals'],
      exc: ['Spare parts: we tell you the price before we fit any', 'Gas beyond the amount booked', 'New wiring or power points', 'Wall work for new pipe routes (installation: ask us first)'],
      extra: 'More than one AC: add them in the note, the price is per unit' },
    office: { inc: ['Desks and work surfaces wiped (cleared desks)', 'Floors vacuumed and mopped', 'Pantry counters, sink and outside of appliances', 'Toilets and basins cleaned', 'Bins emptied', 'Glass doors, door handles and switches', 'Meeting rooms tidied', 'Before you open or after you close', 'Our own products and equipment'],
      exc: ['Papers and things left on desks', 'Inside the fridge and microwave', 'Outside windows', 'Carpet shampoo', 'Inside computers and equipment'],
      extra: 'Inside the pantry fridge, carpet shampoo' }
  },

  statuses: [
    { id: 'booked', name: 'Booked' },
    { id: 'confirmed', name: 'Confirmed and paid' },
    { id: 'onway', name: 'On the way' },
    { id: 'cleaning', name: 'Cleaning' },
    { id: 'done', name: 'Done' },
    { id: 'cancelled', name: 'Cancelled' }
  ]
};
