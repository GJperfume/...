/* ============================================================
   DATA
   ============================================================ */
const PRODUCTS = [
  { id:1, name:"Midnight Oud", cat:"unisex", price:145, oldPrice:180, rating:5, badge:"Best Seller",
    img:"https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=600&q=80",
    desc:"A smoky, resinous oud wrapped in dark rose — for rooms lit by candles.",
    notes:{top:"Saffron, Black Pepper", heart:"Rose, Oud Wood", base:"Amber, Leather"} },
  { id:2, name:"Golden Essence", cat:"women", price:120, oldPrice:null, rating:4, badge:"New",
    img:"https://images.unsplash.com/photo-1587017539504-67cfbddac569?w=600&q=80",
    desc:"Sun-warmed amber and vanilla, gilded with a whisper of orange blossom.",
    notes:{top:"Bergamot, Orange Blossom", heart:"Jasmine, Amber", base:"Vanilla, Tonka Bean"} },
  { id:3, name:"Velvet Rose", cat:"women", price:135, oldPrice:160, rating:5, badge:"Sale",
    img:"https://images.unsplash.com/photo-1592945403407-9caf930b0c58?w=600&q=80",
    desc:"A rose so dense it feels like fabric — powdery, plush, unmistakably evening.",
    notes:{top:"Pink Pepper, Litchi", heart:"Turkish Rose, Peony", base:"Musk, Suede"} },
  { id:4, name:"Ocean Breeze", cat:"men", price:98, oldPrice:null, rating:4, badge:null,
    img:"https://images.unsplash.com/photo-1523293182086-7651a899d37f?w=600&q=80",
    desc:"Salt air and driftwood — the one scent built for daylight, not dark.",
    notes:{top:"Sea Salt, Bergamot", heart:"Fig Leaf, Ambrette", base:"Driftwood, Musk"} },
  { id:5, name:"Royal Amber", cat:"men", price:150, oldPrice:170, rating:5, badge:"Best Seller",
    img:"https://images.unsplash.com/photo-1615368144592-8309d05a5ba8?w=600&q=80",
    desc:"A warm, resinous amber built for winter coats and long dinners.",
    notes:{top:"Cardamom, Bitter Orange", heart:"Cinnamon, Labdanum", base:"Amber, Sandalwood"} },
  { id:6, name:"Noir Signature", cat:"unisex", price:165, oldPrice:null, rating:5, badge:"New",
    img:"https://images.unsplash.com/photo-1541643600914-78b084683601?w=600&q=80",
    desc:"The house signature — black tea, ink, and a base that never quite fades.",
    notes:{top:"Black Tea, Cassis", heart:"Iris, Violet Leaf", base:"Vetiver, Musk"} },
  { id:7, name:"Crystal Bloom", cat:"women", price:110, oldPrice:null, rating:4, badge:null,
    img:"https://images.unsplash.com/photo-1592945403407-9caf930b0c58?w=600&q=80",
    desc:"Sheer white florals over clean musk — the lightest bottle in the house.",
    notes:{top:"Pear, Neroli", heart:"Lily of the Valley, Freesia", base:"White Musk, Cedar"} },
  { id:8, name:"Elite Musk", cat:"men", price:128, oldPrice:145, rating:4, badge:"Sale",
    img:"https://images.unsplash.com/photo-1608528577891-eb055944f2e7?w=600&q=80",
    desc:"Skin-warm musk with a green, bitter edge — worn close, not projected.",
    notes:{top:"Grapefruit, Basil", heart:"Geranium, Cardamom", base:"White Musk, Oakmoss"} },
];

const CATEGORIES = [
  { name:"Women's Perfume", cat:"women", img:"https://images.unsplash.com/photo-1588405748880-12d1d2a59d32?w=500&q=80" },
  { name:"Men's Perfume", cat:"men", img:"https://images.unsplash.com/photo-1615368144592-8309d05a5ba8?w=500&q=80" },
  { name:"Unisex", cat:"unisex", img:"https://images.unsplash.com/photo-1541643600914-78b084683601?w=500&q=80" },
  { name:"Luxury Collection", cat:"all", img:"https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=500&q=80" },
  { name:"Gift Sets", cat:"all", img:"https://images.unsplash.com/photo-1523293182086-7651a899d37f?w=500&q=80" },
  { name:"New Arrivals", cat:"all", img:"https://images.unsplash.com/photo-1587017539504-67cfbddac569?w=500&q=80" },
];

const WHY_US = [
  { icon:'<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>', title:"Authentic Products", text:"Every bottle traced to the perfumer who composed it." },
  { icon:'<path d="M2 12h20M12 2c3 3 3 17 0 20M12 2c-3 3-3 17 0 20"/>', title:"Worldwide Shipping", text:"Dispatched from Paris to almost anywhere, discreetly." },
  { icon:'<rect x="3" y="6" width="18" height="13" rx="1"/><path d="M3 10h18M7 15h4"/>', title:"Secure Payments", text:"Encrypted checkout, no card data stored on our servers." },
  { icon:'<path d="M12 3l2.6 5.6L21 9.3l-4.5 4.2L17.6 20 12 16.8 6.4 20l1.1-6.5L3 9.3l6.4-.7z"/>', title:"Premium Quality", text:"Small batches, aged base notes, no shortcuts." },
  { icon:'<path d="M3 12h13l-3-3m3 3l-3 3"/><path d="M16 6h5v12h-5"/>', title:"Fast Delivery", text:"3–5 days domestic, tracked from the moment it leaves." },
  { icon:'<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 20l1.1-5.4A8.5 8.5 0 1 1 21 11.5z"/>', title:"Customer Support", text:"A real person answers, usually within the hour." },
];

const REVIEWS = [
  { name:"Amara D.", rating:5, text:"Midnight Oud doesn't smell like anything else in my collection — it smells like a decision.", img:"https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&q=80" },
  { name:"Julien P.", rating:5, text:"Royal Amber got three strangers to ask what I was wearing in one week. I'm not exaggerating.", img:"https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&q=80" },
  { name:"Sana K.", rating:4, text:"Velvet Rose is the rare rose that doesn't turn powdery after an hour. It just deepens.", img:"https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&q=80" },
  { name:"Theo R.", rating:5, text:"Noir Signature is the closest thing I've found to a scent with a personality of its own.", img:"https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=150&q=80" },
];
