/** An item of the made-up shop. The price is in rupees and made up as well. */
export interface Item {
  id: string;
  name: string;
  /** The name in Kannada script. */
  kn: string;
  size: string;
  price: number;
}

const SHELVES: Array<[id: string, name: string, kn: string, size: string, price: number]> = [
  ["milk_500ml", "Milk", "ಹಾಲು", "500 ml", 27],
  ["curd_400g", "Curd", "ಮೊಸರು", "400 g", 34],
  ["butter_100g", "Butter", "ಬೆಣ್ಣೆ", "100 g", 61],
  ["paneer_200g", "Paneer", "ಪನೀರ್", "200 g", 92],
  ["bread_400g", "Bread", "ಬ್ರೆಡ್", "400 g", 43],
  ["eggs_6pcs", "Eggs", "ಮೊಟ್ಟೆ", "6 pcs", 48],

  ["onion_1kg", "Onion", "ಈರುಳ್ಳಿ", "1 kg", 36],
  ["potato_1kg", "Potato", "ಆಲೂಗಡ್ಡೆ", "1 kg", 33],
  ["tomato_1kg", "Tomato", "ಟೊಮ್ಯಾಟೊ", "1 kg", 29],
  ["garlic_250g", "Garlic", "ಬೆಳ್ಳುಳ್ಳಿ", "250 g", 58],
  ["ginger_250g", "Ginger", "ಶುಂಠಿ", "250 g", 31],
  ["green_chilli_250g", "Green Chilli", "ಹಸಿ ಮೆಣಸಿನಕಾಯಿ", "250 g", 22],
  ["coriander_leaves_1bunch", "Coriander Leaves", "ಕೊತ್ತಂಬರಿ ಸೊಪ್ಪು", "1 bunch", 12],
  ["curry_leaves_1bunch", "Curry Leaves", "ಕರಿಬೇವು", "1 bunch", 8],
  ["banana_6pcs", "Banana", "ಬಾಳೆಹಣ್ಣು", "6 pcs", 38],
  ["lemon_4pcs", "Lemon", "ನಿಂಬೆಹಣ್ಣು", "4 pcs", 18],

  ["sona_masoori_rice_5kg", "Sona Masoori Rice", "ಸೋನಾ ಮಸೂರಿ ಅಕ್ಕಿ", "5 kg", 335],
  ["sona_masoori_rice_25kg", "Sona Masoori Rice", "ಸೋನಾ ಮಸೂರಿ ಅಕ್ಕಿ", "25 kg", 1580],
  ["basmati_rice_1kg", "Basmati Rice", "ಬಾಸುಮತಿ ಅಕ್ಕಿ", "1 kg", 128],
  ["idli_rice_5kg", "Idli Rice", "ಇಡ್ಲಿ ಅಕ್ಕಿ", "5 kg", 245],
  ["wheat_atta_5kg", "Whole Wheat Atta", "ಗೋಧಿ ಹಿಟ್ಟು", "5 kg", 268],
  ["wheat_atta_10kg", "Whole Wheat Atta", "ಗೋಧಿ ಹಿಟ್ಟು", "10 kg", 515],
  ["ragi_flour_1kg", "Ragi Flour", "ರಾಗಿ ಹಿಟ್ಟು", "1 kg", 57],
  ["maida_500g", "Maida", "ಮೈದಾ", "500 g", 26],
  ["rava_500g", "Rava / Sooji", "ರವೆ", "500 g", 32],
  ["poha_500g", "Poha / Avalakki", "ಅವಲಕ್ಕಿ", "500 g", 37],

  ["toor_dal_1kg", "Toor Dal", "ತೊಗರಿ ಬೇಳೆ", "1 kg", 164],
  ["urad_dal_500g", "Urad Dal", "ಉದ್ದಿನ ಬೇಳೆ", "500 g", 84],
  ["moong_dal_500g", "Moong Dal", "ಹೆಸರು ಬೇಳೆ", "500 g", 72],
  ["chana_dal_500g", "Chana Dal", "ಕಡಲೆ ಬೇಳೆ", "500 g", 53],
  ["green_moong_500g", "Green Moong", "ಹೆಸರು ಕಾಳು", "500 g", 67],
  ["groundnut_500g", "Groundnut", "ಕಡಲೆಕಾಯಿ", "500 g", 88],

  ["salt_1kg", "Salt", "ಉಪ್ಪು", "1 kg", 24],
  ["sugar_1kg", "Sugar", "ಸಕ್ಕರೆ", "1 kg", 46],
  ["jaggery_1kg", "Jaggery", "ಬೆಲ್ಲ", "1 kg", 78],
  ["turmeric_powder_100g", "Turmeric Powder", "ಅರಿಶಿನ ಪುಡಿ", "100 g", 39],
  ["chilli_powder_200g", "Chilli Powder", "ಮೆಣಸಿನ ಪುಡಿ", "200 g", 94],
  ["coriander_powder_100g", "Coriander Powder", "ಕೊತ್ತಂಬರಿ ಪುಡಿ", "100 g", 35],
  ["cumin_100g", "Cumin Seeds", "ಜೀರಿಗೆ", "100 g", 49],
  ["mustard_100g", "Mustard Seeds", "ಸಾಸಿವೆ", "100 g", 17],
  ["sambar_powder_100g", "Sambar Powder", "ಸಾಂಬಾರ್ ಪುಡಿ", "100 g", 54],
  ["tamarind_500g", "Tamarind", "ಹುಣಸೆ ಹಣ್ಣು", "500 g", 97],

  ["sunflower_oil_1l", "Sunflower Oil", "ಸೂರ್ಯಕಾಂತಿ ಎಣ್ಣೆ", "1 L", 142],
  ["groundnut_oil_1l", "Groundnut Oil", "ಕಡಲೆಕಾಯಿ ಎಣ್ಣೆ", "1 L", 189],
  ["coconut_oil_500ml", "Coconut Oil", "ತೆಂಗಿನ ಎಣ್ಣೆ", "500 ml", 136],
  ["ghee_500ml", "Ghee", "ತುಪ್ಪ", "500 ml", 318],

  ["tea_powder_250g", "Tea Powder", "ಚಹಾ ಪುಡಿ", "250 g", 118],
  ["tea_powder_500g", "Tea Powder", "ಚಹಾ ಪುಡಿ", "500 g", 229],
  ["coffee_powder_200g", "Coffee Powder", "ಕಾಫಿ ಪುಡಿ", "200 g", 112],
  ["biscuits_glucose_300g", "Biscuits - Glucose", "ಬಿಸ್ಕತ್ತು", "300 g", 41],
  ["biscuits_marie_250g", "Biscuits - Marie", "ಮೇರಿ ಬಿಸ್ಕತ್ತು", "250 g", 44],
  ["rusk_300g", "Rusk", "ರಸ್ಕ್", "300 g", 52],
  ["vermicelli_400g", "Vermicelli", "ಶಾವಿಗೆ", "400 g", 47],

  ["detergent_powder_1kg", "Detergent Powder", "ಪುಡಿ ಸೋಪು", "1 kg", 116],
  ["detergent_bar_250g", "Detergent Bar", "ಸೋಪು ಬಾರ್", "250 g", 19],
  ["dishwash_bar_300g", "Dishwash Bar", "ಪಾತ್ರೆ ಸೋಪು", "300 g", 28],
  ["bathing_soap_100g", "Bathing Soap", "ಸ್ನಾನದ ಸೋಪು", "100 g", 42],
  ["toothpaste_100g", "Toothpaste", "ಟೂತ್‌ಪೇಸ್ಟ್", "100 g", 63],
  ["agarbatti_20pcs", "Agarbatti", "ಅಗರಬತ್ತಿ", "20 pcs", 21],
  ["matchbox_10pcs", "Matchbox", "ಬೆಂಕಿಪೊಟ್ಟಣ", "10 pcs", 14],
];

export const CATALOGUE: Item[] = SHELVES.map(([id, name, kn, size, price]) => ({ id, name, kn, size, price }));

/** What every model is told, followed by all that the shop sells. */
export const SYSTEM = `You take orders for a small grocery shop in Hospet, Karnataka. Customers write in English, in Kannada, or in Kannada typed in English letters.

You see the basket as it is now and one message from the customer. When the message changes the basket, call set_basket once, with the whole basket as it should be afterwards. When it changes nothing, do not call it.

- The shop has only the items listed here, in these sizes. To give the amount a customer asks for, use as many packets as it takes.
- When it is not clear which item or size the customer wants, ask. Do not choose for them.
- When the shop does not have something, say so.
- Do not add, remove or change anything the customer did not ask for.
- Keep your reply short, and write it in the customer's language.

Items:
${CATALOGUE.map((i) => `${i.id}: ${i.name} (${i.kn}), ${i.size}, ₹${i.price}`).join("\n")}`;
