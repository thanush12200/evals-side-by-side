import { describe, expect, it } from "vitest";
import { takeOrder } from "@/suites/kannada/rules";
import { CATALOGUE } from "@/suites/kannada/shop";
import type { Line } from "@/suites/types";

type Counts = Record<string, number>;
/**
 * The kind of message, the message, what is different in the basket afterwards (0 for gone, {} for nothing at all),
 * and words the reply has to hold. The basket before is BASKET unless the row brings its own.
 */
type Row = [kind: number, message: string, change: Counts, reply?: string[], basket?: Counts];

/*
 * The kinds: 1 things with amounts, 2 a thing without one, 3 a thing in two sizes, 4 a word that fits several items,
 * 5 not sold here, 6 take out, 7 change how many, 8 one thing for another, 9 a change of mind, 10 a question.
 */
const BASKET: Counts = { milk_500ml: 2, sugar_1kg: 1, bread_400g: 1 };
const EMPTY: Counts = { milk_500ml: 0, sugar_1kg: 0, bread_400g: 0 };
const ONLY_MILK: Counts = { sugar_1kg: 0, bread_400g: 0 };
const DALS = ["Toor Dal", "Urad Dal", "Moong Dal", "Chana Dal"];
const OILS = ["Sunflower Oil", "Groundnut Oil", "Coconut Oil"];

const ENGLISH: Row[] = [
  [1, "Hi, two packets of curd and half a kilo of rava please", { curd_400g: 2, rava_500g: 1 }],
  [1, "3 litres of sunflower oil, 750 g ginger and a dozen eggs", { sunflower_oil_1l: 3, ginger_250g: 3, eggs_6pcs: 2 }],
  [1, "Please send 1 1/2 kg poha and quarter kg garlic", { poha_500g: 3, garlic_250g: 1 }],
  [1, "toor dal 2kg, coriander leaves x3, salt - 1 packet", { toor_dal_1kg: 2, coriander_leaves_1bunch: 3, salt_1kg: 1 }],
  [1, "I need three quarters of a kilo of green chillies", { green_chilli_250g: 3 }],
  [1, "two hundred grams of mustard seeds and eight lemons", { mustard_100g: 2, lemon_4pcs: 2 }],
  [1, "two hundred fifty grams of ginger and 2 packets of eggs", { ginger_250g: 1, eggs_6pcs: 2 }],
  [1, "2 packets each of curd and paneer", { curd_400g: 2, paneer_200g: 2 }],
  [1, "Add ghee. Actually, also add butter", { ghee_500ml: 1, butter_100g: 1 }],
  [1, "2 curd and remove the bread", { curd_400g: 2, bread_400g: 0 }],
  [1, "1 kg of bananas", {}, ["6 pcs"]],
  [2, "Can I get some ghee?", { ghee_500ml: 1 }],
  [2, "add coffee powder and toothpaste", { coffee_powder_200g: 1, toothpaste_100g: 1 }],
  [2, "I'd like to order paneer", { paneer_200g: 1 }],
  [3, "Need tea powder", {}, ["250 g", "500 g"]],
  [3, "a small packet of tea and the biggest bag of sona masoori rice", { tea_powder_250g: 1, sona_masoori_rice_25kg: 1 }],
  [3, "1 kg tea powder and 20 kg wheat atta", { tea_powder_500g: 2, wheat_atta_10kg: 2 }],
  [3, "two 250 g packets of tea powder", { tea_powder_250g: 2 }],
  [4, "2 kg dal and a matchbox", { matchbox_10pcs: 1 }, DALS],
  [4, "I want some cooking oil", {}, OILS],
  [4, "please add biscuits", {}, ["Glucose", "Marie"]],
  [4, "milk or curd", {}, ["Milk", "Curd"]],
  [5, "1 kg chicken and 2 loaves of bread", { bread_400g: 3 }, ["chicken"]],
  [5, "shampoo, 1 kg salt and maggi noodles", { salt_1kg: 1 }, ["shampoo", "maggi"]],
  [5, "Do you have olive oil?", {}, ["olive oil"]],
  [5, "Any carrots? If not just 1 kg tomatoes", { tomato_1kg: 1 }, ["carrots"]],
  [6, "take the bread out", { bread_400g: 0 }],
  [6, "I don't want the sugar any more", { sugar_1kg: 0 }],
  [6, "Empty my basket please", EMPTY],
  [6, "cancel everything and send 1 kg onions", { ...EMPTY, onion_1kg: 1 }],
  [6, "remove milk and sugar, add 6 bananas", { milk_500ml: 0, sugar_1kg: 0, banana_6pcs: 1 }],
  [6, "I changed my mind about the bread, please remove it", { bread_400g: 0 }],
  [6, "remove everything except the milk", ONLY_MILK],
  [6, "just keep the milk, remove the rest", ONLY_MILK],
  [6, "don't remove the milk", {}],
  [6, "2 curd, bread not needed", { curd_400g: 2, bread_400g: 0 }],
  [6, "no need of sugar", { sugar_1kg: 0 }],
  [6, "I don't want the milk. Send me the small packet of tea powder", { milk_500ml: 0, tea_powder_250g: 1 }],
  [7, "make the milk 4 packets", { milk_500ml: 4 }],
  [7, "one more bread please", { bread_400g: 2 }],
  [7, "one less milk", { milk_500ml: 1 }],
  [7, "two packets of milk won't be enough, make it four", { milk_500ml: 4 }],
  [7, "increase sugar to 3 packets", { sugar_1kg: 3 }],
  [7, "increase milk from 2 to 4", { milk_500ml: 4 }],
  [7, "sugar should be 2", { sugar_1kg: 2 }],
  [7, "one more atta", { wheat_atta_10kg: 2 }, [], { wheat_atta_10kg: 1 }],
  [8, "swap the bread for rusk", { bread_400g: 0, rusk_300g: 1 }],
  [8, "jaggery instead of sugar please", { sugar_1kg: 0, jaggery_1kg: 1 }],
  [8, "Replace the milk with 3 packets of curd", { milk_500ml: 0, curd_400g: 3 }],
  [8, "curd instead of milk", { milk_500ml: 0, curd_400g: 2 }],
  [8, "milk instead of bread and 2 curd", { bread_400g: 0, milk_500ml: 3, curd_400g: 2 }],
  [9, "Add a kilo of potatoes. No wait, not potatoes, give me onions instead", { onion_1kg: 1 }],
  [9, "give me 2 butter... sorry, make that 3", { butter_100g: 3 }],
  [9, "1 kg maida, no, not maida, 1 kg ragi flour instead", { ragi_flour_1kg: 1 }],
  [9, "Add coffee powder... actually no, the small tea powder", { tea_powder_250g: 1 }],
  [9, "Give me 2 kg tomatoes, no wait, 3 kg", { tomato_1kg: 3 }],
  [9, "Put 1 kg onion and 1 kg potato. Actually leave out the onion", { potato_1kg: 1 }],
  [9, "ghee 1, no make it butter", { butter_100g: 1 }],
  [9, "add ghee and 2 curd. Not curd, sorry, paneer", { ghee_500ml: 1, paneer_200g: 2 }],
  [9, "remove the milk. No, keep the milk", {}],
  [9, "500 g tea powder. No, that's too much, the 250 g packet is enough", { tea_powder_250g: 1 }],
  [10, "How much is the ghee?", {}, ["318"]],
  [10, "Do you have idli rice?", {}, ["Idli Rice"]],
  [10, "what's the price of onions today", {}, ["36"]],
  [10, "how much is 2 kg onion", {}, ["36", "72"]],
  [10, "How much is my total?", {}, ["₹143"]],
  [10, "Add 2 curd. Any ghee?", { curd_400g: 2 }, ["Ghee"]],
  [10, "can you add ghee and butter?", { ghee_500ml: 1, butter_100g: 1 }],
];

const KANNADA: Row[] = [
  [1, "ಎರಡು ಪ್ಯಾಕೆಟ್ ಮೊಸರು ಮತ್ತು ಒಂದು ಕೆಜಿ ಉಪ್ಪು ಕೊಡಿ", { curd_400g: 2, salt_1kg: 1 }],
  [1, "ಅರ್ಧ ಕೆಜಿ ಅವಲಕ್ಕಿ, ಕಾಲು ಕೆಜಿ ಶುಂಠಿ ಬೇಕು", { poha_500g: 1, ginger_250g: 1 }],
  [1, "ಹನ್ನೆರಡು ಮೊಟ್ಟೆ ಕಳಿಸಿ", { eggs_6pcs: 2 }],
  [1, "ಒಂದೂವರೆ ಕೆಜಿ ಮೈದಾ ಹಾಕಿ", { maida_500g: 3 }],
  [1, "೨ ಕೆ.ಜಿ. ಈರುಳ್ಳಿ, ಮುಕ್ಕಾಲು ಕೆ.ಜಿ. ಬೆಳ್ಳುಳ್ಳಿ", { onion_1kg: 2, garlic_250g: 3 }],
  [1, "ಕಡಲೆಕಾಯಿ ಎಣ್ಣೆ ಎರಡು ಲೀಟರ್, ಹೆಸರು ಕಾಳು ಐನೂರು ಗ್ರಾಂ", { groundnut_oil_1l: 2, green_moong_500g: 1 }],
  [2, "ತುಪ್ಪ ಬೇಕು", { ghee_500ml: 1 }],
  [2, "ನನಗೆ ಬೆಲ್ಲ ಮತ್ತು ಜೀರಿಗೆ ಬೇಕಾಗಿದೆ", { jaggery_1kg: 1, cumin_100g: 1 }],
  [3, "ಚಹಾ ಪುಡಿ ಕೊಡಿ", {}, ["250 g", "500 g"]],
  [3, "ದೊಡ್ಡ ಪ್ಯಾಕೆಟ್ ಚಹಾ ಪುಡಿ ಒಂದು ಕೊಡಿ", { tea_powder_500g: 1 }],
  [3, "ಹತ್ತು ಕೆಜಿ ಗೋಧಿ ಹಿಟ್ಟು ಕಳುಹಿಸಿ", { wheat_atta_10kg: 1 }],
  [3, "ಗೋಧಿ ಹಿಟ್ಟು ಐದು ಕೆಜಿ ಚೀಲ ಎರಡು ಕೊಡಿ", { wheat_atta_5kg: 2 }],
  [4, "ಒಂದು ಕೆಜಿ ಬೇಳೆ ಕೊಡಿ", {}, DALS],
  [4, "ಹಿಟ್ಟು ಬೇಕಿತ್ತು", {}, ["Whole Wheat Atta", "Ragi Flour"]],
  [4, "ಎಣ್ಣೆ ಮತ್ತು ಎರಡು ಕಟ್ಟು ಕೊತ್ತಂಬರಿ ಸೊಪ್ಪು", { coriander_leaves_1bunch: 2 }, OILS],
  [5, "ಒಂದು ಕೆಜಿ ಚಿಕನ್ ಮತ್ತು ನಾಲ್ಕು ನಿಂಬೆಹಣ್ಣು", { lemon_4pcs: 1 }, ["ಚಿಕನ್"]],
  [5, "ಜಾಮ್ ಒಂದು ಬಾಟಲಿ, ಉಪ್ಪು ಎರಡು ಕೊಡಿ", { salt_1kg: 2 }, ["ಜಾಮ್"]],
  [6, "ಸಕ್ಕರೆ ತೆಗೆದುಹಾಕಿ", { sugar_1kg: 0 }],
  [6, "ಬ್ರೆಡ್ ಬೇಡ", { bread_400g: 0 }],
  [6, "ಎಲ್ಲವನ್ನೂ ರದ್ದು ಮಾಡಿ", EMPTY],
  [6, "ಪೂರ್ತಿ ಆರ್ಡರ್ ಕ್ಯಾನ್ಸಲ್ ಮಾಡಿ", EMPTY],
  [6, "ಹಾಲು ಮತ್ತು ಸಕ್ಕರೆ ಬೇಡ, ಎರಡು ಮೊಸರು ಕೊಡಿ", { milk_500ml: 0, sugar_1kg: 0, curd_400g: 2 }],
  [7, "ಹಾಲು ಐದು ಪ್ಯಾಕೆಟ್ ಮಾಡಿ", { milk_500ml: 5 }],
  [7, "ಇನ್ನೊಂದು ಪ್ಯಾಕೆಟ್ ಹಾಲು ಸೇರಿಸಿ", { milk_500ml: 3 }],
  [7, "ಒಂದು ಹಾಲು ಕಡಿಮೆ ಮಾಡಿ", { milk_500ml: 1 }],
  [7, "ಸಕ್ಕರೆಯನ್ನು ಮೂರಕ್ಕೆ ಹೆಚ್ಚಿಸಿ", { sugar_1kg: 3 }],
  [7, "ಮೊಸರು ಎರಡಕ್ಕೆ ಇಳಿಸಿ", { curd_400g: 2 }, [], { curd_400g: 5, salt_1kg: 1 }],
  [8, "ಸಕ್ಕರೆಯ ಬದಲು ಬೆಲ್ಲ ಕೊಡಿ", { sugar_1kg: 0, jaggery_1kg: 1 }],
  [8, "ಬ್ರೆಡ್ ತೆಗೆದು ರಸ್ಕ್ ಹಾಕಿ", { bread_400g: 0, rusk_300g: 1 }],
  [9, "ಒಂದು ಕೆಜಿ ಆಲೂಗಡ್ಡೆ ಕೊಡಿ, ಅಲ್ಲ, ಆಲೂಗಡ್ಡೆ ಬೇಡ, ಈರುಳ್ಳಿ ಕೊಡಿ", { onion_1kg: 1 }],
  [9, "ಬೆಣ್ಣೆ ಹಾಕಿ... ಇಲ್ಲ ಇಲ್ಲ, ಬೆಣ್ಣೆ ಅಲ್ಲ, ತುಪ್ಪ ಹಾಕಿ", { ghee_500ml: 1 }],
  [9, "ಮೂರು ಪನೀರ್ ಕೊಡಿ, ಅಲ್ಲ ಎರಡು ಸಾಕು", { paneer_200g: 2 }],
  [9, "ಚಹಾ ಪುಡಿ 500 ಗ್ರಾಂ, ಬೇಡ ಜಾಸ್ತಿ ಆಯ್ತು, 250 ಗ್ರಾಂ ಸಾಕು", { tea_powder_250g: 1 }],
  [9, "ಎರಡು ಕೆಜಿ ಆಲೂಗಡ್ಡೆ ಕೊಡಿ, ಅಲ್ಲ ಅಲ್ಲ, ಈರುಳ್ಳಿ ಎರಡು ಕೆಜಿ ಕೊಡಿ", { onion_1kg: 2 }],
  [10, "ತುಪ್ಪದ ಬೆಲೆ ಎಷ್ಟು?", {}, ["318"]],
  [10, "ಪನೀರ್ ಇದೆಯಾ?", {}, ["Paneer"]],
  [10, "ಒಟ್ಟು ಎಷ್ಟು ಆಯ್ತು?", {}, ["₹143"]],
  [10, "ತೊಗರಿ ಬೇಳೆ ಎಷ್ಟು ರೂಪಾಯಿ?", {}, ["164"]],
];

const TYPED: Row[] = [
  [1, "anna 3 packet mosru kodi", { curd_400g: 3 }],
  [1, "arda kg rave, kaal kg bellulli beku", { rava_500g: 1, garlic_250g: 1 }],
  [1, "ulligaddi 2 kg batati 1 kg haakri", { onion_1kg: 2, potato_1kg: 1 }],
  [1, "yardu dajan motte kalsi", { eggs_6pcs: 4 }],
  [1, "ondvare kg avlakki mattu mukkal kg shunti", { poha_500g: 3, ginger_250g: 3 }],
  [1, "shenga ardha kg, kothmiri soppu eradu kattu", { groundnut_500g: 1, coriander_leaves_1bunch: 2 }],
  [1, "togri bele 1kg, uddin bele arda kg, uppu 2", { toor_dal_1kg: 1, urad_dal_500g: 1, salt_1kg: 2 }],
  [1, "tuppa haki, sorry, benne kooda haki", { ghee_500ml: 1, butter_100g: 1 }],
  [1, "paneer piece ardha kodi", { paneer_200g: 1 }],
  [1, "yarad packet uppu, yaradu kattu karibevu", { salt_1kg: 2, curry_leaves_1bunch: 2 }],
  [1, "kharada pudi 2, jalakada sabun 3", { chilli_powder_200g: 2, bathing_soap_100g: 3 }],
  [1, "ardh dajan balehann, 8 limbehann", { banana_6pcs: 1, lemon_4pcs: 2 }],
  [2, "thuppa kodri", { ghee_500ml: 1 }],
  [2, "togri bele kadle bele kothmiri pudi haakri", { toor_dal_1kg: 1, chana_dal_500g: 1, coriander_powder_100g: 1 }],
  [5, "haalu pudi kodi", {}, ["haalu pudi"]],
  [2, "jeerige mattu sasive haki", { cumin_100g: 1, mustard_100g: 1 }],
  [2, "oodinakaddi beku, benkipottana kooda", { agarbatti_20pcs: 1, matchbox_10pcs: 1 }],
  [3, "chapati hittu beku", {}, ["5 kg", "10 kg"]],
  [3, "sanna packet chaha pudi ondu", { tea_powder_250g: 1 }],
  [3, "sona masuri akki 25 kg", { sona_masoori_rice_25kg: 1 }],
  [3, "2 250 gram chaha pudi kodi", { tea_powder_250g: 2 }],
  [4, "bele ardha kg kodi", {}, DALS],
  [4, "enne beku 1 litre", {}, OILS],
  [4, "adgi enni beku", {}, ["Which one", ...OILS]],
  [4, "olle akki ondu kg kodi", {}, ["Basmati Rice", "Idli Rice"]],
  [4, "haalu athava mosaru kodi", {}, ["Milk", "Curd"]],
  [5, "jolada hittu 2 kg, uppu ond kg", { salt_1kg: 1 }, ["jolada"]],
  [5, "badanekayi arda kilo, tamate 2 kilo", { tomato_1kg: 2 }, ["badanekayi"]],
  [5, "phenyl ond batli, uppu ond cheela", { salt_1kg: 1 }, ["phenyl"]],
  [6, "haalu beda", { milk_500ml: 0 }],
  [6, "sakre tegdu haki", { sugar_1kg: 0 }],
  [6, "yella beda, cancel madi", EMPTY],
  [6, "haalu bittu ella tegi", ONLY_MILK],
  [6, "bari haalu saaku, ella beda", ONLY_MILK],
  [6, "beda haalu", { milk_500ml: 0 }],
  [6, "haalu matra irli, ulididdella tegi", ONLY_MILK],
  [6, "haalu ashte irali, ulida yella tegi", ONLY_MILK],
  [7, "haalu 4 madi", { milk_500ml: 4 }],
  [7, "innond haalu haki", { milk_500ml: 3 }],
  [7, "haalu ondu kammi madri", { milk_500ml: 1 }],
  [7, "ondu haalu saaku", { milk_500ml: 1 }],
  [7, "haalu kammi madi", { milk_500ml: 1 }],
  [7, "haalu 3 change madi", { milk_500ml: 3 }],
  [8, "bread badlu rusk kodi", { bread_400g: 0, rusk_300g: 1 }],
  [8, "sakkare badli 2 kg bella haakri", { sugar_1kg: 0, jaggery_1kg: 2 }],
  [9, "1 kg eerulli kodi, illa illa eerulli beda, 2 kg aalugadde kodi", { potato_1kg: 2 }],
  [9, "benne haki, benne alla thuppa haki", { ghee_500ml: 1 }],
  [9, "eradu kg alugadde kodi, alla alla irulli eradu kg", { onion_1kg: 2 }],
  [9, "2 haalu, alla, 3 haalu", { milk_500ml: 5 }],
  [9, "chaha pudi 500 gram kodi, beda jaasti aagtaiti, 250 gram saaku", { tea_powder_250g: 1 }],
  [10, "kadlebele yeshtu ri", {}, ["53"]],
  [10, "shenga enni aitenri", {}, ["Groundnut Oil"]],
  [10, "ella serisi eshtu aagutte", {}, ["₹143"]],
  [10, "akki rate kammi ideya", {}, ["Basmati Rice"]],
];

const MIXED: Row[] = [
  [1, "2 packet curd mattu 1 kg salt beku", { curd_400g: 2, salt_1kg: 1 }],
  [1, "half kg groundnut haaki, eggs one dozen", { groundnut_500g: 1, eggs_6pcs: 2 }],
  [1, "sir 1 litre groundnut oil kodi plus 500 gram rava", { groundnut_oil_1l: 1, rava_500g: 1 }],
  [1, "one kg toor dal mattu hesaru bele ardha kg kodi", { toor_dal_1kg: 1, moong_dal_500g: 1 }],
  [1, "coconut oil 1 litre beku, lemon 8", { coconut_oil_500ml: 2, lemon_4pcs: 2 }],
  [2, "butter add madi", { butter_100g: 1 }],
  [2, "nanage curry leaves mattu toothpaste beku", { curry_leaves_1bunch: 1, toothpaste_100g: 1 }],
  [3, "atta beku", {}, ["5 kg", "10 kg"]],
  [3, "tea powder dodda packet kodi", { tea_powder_500g: 1 }],
  [3, "atta 5 kg wala packet ondu", { wheat_atta_5kg: 1 }],
  [4, "rice beku 5 kg", {}, ["Sona Masoori Rice", "Basmati Rice", "Idli Rice"]],
  [4, "soap beku mattu 1 kg sugar", { sugar_1kg: 2 }, ["Bathing Soap", "Dishwash Bar"]],
  [5, "1 kg chicken mattu 2 packet marie biscuit kodi", { biscuits_marie_250g: 2 }, ["chicken"]],
  [6, "bread remove madi", { bread_400g: 0 }],
  [6, "full order cancel madi", EMPTY],
  [6, "sugar beda, onion 2 kg kodi", { sugar_1kg: 0, onion_1kg: 2 }],
  [6, "add curd, remove maadi bread", { curd_400g: 1, bread_400g: 0 }],
  [7, "milk 3 packet madi", { milk_500ml: 3 }],
  [7, "one more bread haaki", { bread_400g: 2 }],
  [7, "sugar ondu kg jasti madi", { sugar_1kg: 2 }],
  [7, "milk ondu packet kammi madi", { milk_500ml: 1 }],
  [7, "sugar quantity 3 ge increase maadi", { sugar_1kg: 3 }],
  [8, "sugar badlu jaggery kodi", { sugar_1kg: 0, jaggery_1kg: 1 }],
  [8, "bread change madi rusk haaki", { bread_400g: 0, rusk_300g: 1 }],
  [9, "1 kg onion add madi, sorry onion beda, tomato kodi", { tomato_1kg: 1 }],
  [9, "2 packet curd kodi, no no 3 packet kodi", { curd_400g: 3 }],
  [9, "paneer add maadi, alla curd add maadi", { curd_400g: 1 }],
  [9, "1 kg tomato haaki, sorry tomato beda potato 1 kg", { potato_1kg: 1 }],
  [9, "tea powder 500 g, illa beda too much aagutte, 250 g packet saaku", { tea_powder_250g: 1 }],
  [10, "ghee price eshtu?", {}, ["318"]],
  [10, "paneer available ideya?", {}, ["Paneer"]],
  [10, "basmati rice rate yeshtu 1 kg ge", {}, ["128"]],
];

const lines = (counts: Counts): Line[] =>
  Object.entries(counts).flatMap(([item_id, quantity]) => (quantity > 0 ? [{ item_id, quantity }] : []));
const byId = (basket: Line[]): Counts => Object.fromEntries(basket.map((l) => [l.item_id, l.quantity]));

function check([, message, change, reply = [], basket = BASKET]: Row) {
  const got = takeOrder(message, lines(basket));
  if (Object.keys(change).length === 0) expect(got.basket).toBeUndefined();
  else expect(byId(got.basket ?? [])).toEqual(byId(lines({ ...basket, ...change })));
  for (const words of reply) expect(got.reply).toContain(words);
}

describe.each([
  ["English", ENGLISH],
  ["Kannada script", KANNADA],
  ["Kannada in English letters", TYPED],
  ["a mix of both", MIXED],
])("orders in %s", (_, rows) => {
  it.each(rows)("kind %i: %s", (...row) => check(row));
  it("covers every kind of message", () => expect(new Set(rows.map(([kind]) => kind)).size).toBe(10));
});

describe("what must not happen", () => {
  it.each(["ok thank you", "Good morning", "", "👍", "ಸರಿ, ಧನ್ಯವಾದಗಳು", "sari anna, saaku", "hmm ok bro", "that's all", "hegiddira"])(
    "changes nothing for a message without an order: %s",
    (message) => {
      expect(takeOrder(message, lines(BASKET)).basket).toBeUndefined();
      expect(takeOrder(message, lines(BASKET)).reply).not.toBe("");
    },
  );
  it("leaves the basket it was given alone", () => {
    const basket = lines(BASKET);
    takeOrder("remove milk, 2 kg sugar", basket);
    expect(basket).toEqual(lines(BASKET));
  });
  it.each(["beda", "ಬೇಡ", "no thanks", "This is my order", "I need noodles. No, forget it", "2 packet noodles kodi, illa 4 packet kodi"])("leaves the only thing in the basket alone: %s", (message) => {
    check([6, message, {}, [], { curd_400g: 2 }]);
    check([6, "remove it", { curd_400g: 0 }, [], { curd_400g: 2 }]);
  });
  it("takes back only what the message itself added", () => {
    check([9, "add 3 milk, no, not milk, 1 curd instead", { curd_400g: 1 }]);
    check([9, "ondu haalu kodi, illa haalu beda, mosaru kodi", { curd_400g: 1 }]);
  });
  it("asks which one to take out when two fit, and does not ask when only one is there", () => {
    check([6, "remove the dal", {}, ["Toor Dal", "Chana Dal"], { toor_dal_1kg: 1, chana_dal_500g: 2 }]);
    check([6, "remove the dal", { toor_dal_1kg: 0 }, [], { toor_dal_1kg: 1, salt_1kg: 1 }]);
    check([6, "atta beda", { wheat_atta_10kg: 0 }, [], { wheat_atta_10kg: 1, salt_1kg: 1 }]);
  });
  it("takes a size in a removal for which packet it is, not for how much of it", () => {
    check([6, "remove the 5 kg atta", { wheat_atta_5kg: 0 }, [], { wheat_atta_5kg: 2, salt_1kg: 1 }]);
    check([6, "dodda atta packet beda", { wheat_atta_10kg: 0 }, [], { wheat_atta_10kg: 2, salt_1kg: 1 }]);
    check([6, "remove one 5 kg atta", { wheat_atta_5kg: 1 }, [], { wheat_atta_5kg: 2, salt_1kg: 1 }]);
    check([6, "1 kg salt tegi", { salt_1kg: 1 }, [], { salt_1kg: 2 }]);
  });
  it("keeps a thing until it is clear what comes in its place", () => {
    check([8, "replace the bread with biscuits", {}, ["Marie", "Glucose"]]);
    check([8, "ಸಕ್ಕರೆ ಬದಲು ಅಕ್ಕಿ ಕೊಡಿ", {}, ["Idli Rice"]]);
    check([8, "sugar badlu carrot kodi", {}, ["carrot"]]);
    check([8, "bread beda, carrot kodi", { bread_400g: 0 }, ["carrot"]]);
  });
  it.each([
    "Send 2 kg onions by 6 pm", "onion 2 kg, deliver at 5:30", "For 4 people, 2 kg onions", "2 kg onion tomorrow before 9", "naale 9 gantege 2 kg ullagaddi kalsi",
    "ಈರುಳ್ಳಿ ಎರಡು ಕೆಜಿ, ಐದು ಗಂಟೆಗೆ ಕಳುಹಿಸಿ",
  ])("does not take a time or a number of people for an amount: %s", (message) => {
    check([1, message, { onion_1kg: 2 }]);
    expect(takeOrder(message, []).reply).not.toContain("do not have");
  });
  it.each(["50 rupees sugar", "sugar for Rs. 100", "₹100 sakkare kodi", "ನೂರು ರೂಪಾಯಿ ಸಕ್ಕರೆ ಕೊಡಿ"])("asks how many when only the money is named: %s", (message) =>
    check([1, message, {}, ["Sugar", "how many"]]),
  );
  it("does not add a thing that was to be taken out", () => {
    check([6, "remove the paneer", {}, ["Paneer"]]);
    check([6, "tuppa beda", {}, ["Ghee"]]);
  });
});

describe("the whole shop", () => {
  it.each(CATALOGUE)("knows $id by its English and Kannada name", (item) => {
    const one = [{ item_id: item.id, quantity: 1 }];
    expect(takeOrder(`${item.name} ${item.size}`, []).basket).toEqual(one);
    // The shop's Kannada name for the glucose biscuits is the word for any biscuit, so on its own it has to be asked about.
    if (item.id !== "biscuits_glucose_300g") expect(takeOrder(`${item.kn} ${item.size}`, []).basket).toEqual(one);
  });
  it.each(CATALOGUE)("says the price of $id", (item) => {
    expect(takeOrder(`${item.name} ${item.size} price?`, [])).toEqual({ reply: expect.stringContaining(`₹${item.price}`) });
  });
});
