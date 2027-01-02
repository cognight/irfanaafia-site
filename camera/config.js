// Guest camera (irfanaafia.com/camera): settings. This is the one place to change dates and limits.
window.CAMERA = {
  // Where photos are sent, one address for each side of the hall.
  sendTo: { men: "https://script.google.com/macros/s/AKfycbxpbEkskLc9zeF-0Tqy_npUbIzKpZlVCALVWPJdHD1zJeEKz10pvppg5NNDRGwYuYIMNQ/exec", women: "https://script.google.com/macros/s/AKfycbxpbEkskLc9zeF-0Tqy_npUbIzKpZlVCALVWPJdHD1zJeEKz10pvppg5NNDRGwYuYIMNQ/exec" },

  // Every new photo and video is saved to this side, so it all lands on Aafia's review page first. Guests are never asked.
  side: "women",

  events: {
    shadi:  { name: "Shadi",  date: "January 5, 2027" },
    walima: { name: "Walima", date: "January 11, 2027" }
  },
  // From this moment the page is the Walima camera (new date on the frames).
  walimaFrom: "2027-01-08T12:00:00-06:00",

  longSide: 2048,      // photos are made this big, at most, on the long side
  quality: 0.86,
  thumbSide: 400,
  // Short videos, by holding the round button. true = on for everyone, false = off, "practice" = only on the practice page.
  video: true,
  zoom: true,          // true = everyone, "practice" = the practice page only, false = off
  practice: false,     // true = a page for trying things, at /camera/?practice, that saves to the Practice folder
  videoSeconds: 15,
  videoMB: 12,         // a phone that makes big files stops a little sooner
  maxPickMB: 80        // the biggest picture we try to open from a phone's own photos
};
