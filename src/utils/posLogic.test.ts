import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_PRODUCTS,
  PAST_POS_PART14_TO_18_PRODUCTS,
  aggregateCustomerUtang,
  calculateCartTotals,
  calculateProductProfit,
  computeCheckoutSettlement,
  computeDailyDrawerMetrics,
  computeDailySalesSeries,
  computeWeeklySalesSeries,
  deduplicateCatalogKeepLatest,
  findDuplicateBarcode,
  formatLocalDateKey,
  formatPHP,
  generateNextSku,
  generateReceiptNumber,
  generateSevenDayStoreSimulation,
  isCigaretteProduct,
  mergeCatalogKeepNewBatch,
  mergeStoreCatalogWithImports,
  parsePastPosCsv,
} from './posLogic';
import { CartItem, Product, SaleTransaction, UtangPaymentTransaction } from '../types/pos';

test('INITIAL_PRODUCTS contains all 17,016 deduplicated Past POS items (Parts 1–18 + Cigarettes, keeping newest on duplicate) with Firestore-safe fields', () => {
  assert.equal(INITIAL_PRODUCTS.length, 17016);
  const cigs = INITIAL_PRODUCTS.filter((p) => isCigaretteProduct(p));
  assert.equal(cigs.length, 101);

  // Every item must satisfy Firestore pos_products security rules and have unique ID & barcode
  const seenIds = new Set<string>();
  const seenBarcodes = new Set<string>();
  const idRegex = /^[a-zA-Z0-9_-]+$/;
  for (const prod of INITIAL_PRODUCTS) {
    assert.ok(
      prod.id.length >= 1 && prod.id.length <= 100 && idRegex.test(prod.id),
      `Invalid Firestore ID: ${prod.id}`
    );
    assert.ok(prod.barcode.length >= 1 && prod.barcode.length <= 64);
    assert.ok(prod.name.length >= 1 && prod.name.length <= 160);
    assert.ok(prod.category.length >= 1 && prod.category.length <= 80);
    assert.equal(prod.capitalPrice, 0);
    assert.ok(prod.sellingPrice >= 0 && prod.sellingPrice <= 10000000);
    assert.ok(prod.stock >= -100000 && prod.stock <= 1000000);

    const idKey = prod.id.toLowerCase();
    assert.equal(seenIds.has(idKey), false, `Duplicate ID found: ${prod.id}`);
    seenIds.add(idKey);

    const bcKey = prod.barcode.toLowerCase();
    assert.equal(seenBarcodes.has(bcKey), false, `Duplicate barcode found: ${prod.barcode}`);
    seenBarcodes.add(bcKey);
  }

  // Spot-check original J&S CALIBARA items & Cigarette items
  const bearBrand = INITIAL_PRODUCTS.find((p) => p.barcode === '4800361395397');
  assert.equal(bearBrand?.name, 'BEAR BRAND MILK W/IRON 13+1/33G-P');
  assert.equal(bearBrand?.sellingPrice, 151.45);

  const testItem = INITIAL_PRODUCTS.find((p) => p.barcode === '41234567890');
  assert.equal(testItem?.name, 'Test Item 2016');
  assert.equal(testItem?.sellingPrice, 15);

  const renewal = INITIAL_PRODUCTS.find((p) => p.barcode === 'renew01');
  assert.equal(renewal?.name, 'Lucky Grocers Card Renewal');

  const camelStick = INITIAL_PRODUCTS.find((p) => p.barcode === '40329055');
  assert.equal(camelStick?.category, 'Cigarettes');
  assert.equal(camelStick?.sellingPrice, 8);

  // Spot-check newly imported products_part1.csv items (including trailing-dot IDs & multi-barcodes)
  const kropek = INITIAL_PRODUCTS.find((p) => p.barcode === '000000');
  assert.equal(kropek?.name, 'kropek');
  assert.equal(kropek?.sellingPrice, 8);

  const happyRegular = INITIAL_PRODUCTS.find((p) => p.id === 'pos-0145');
  const happyDot = INITIAL_PRODUCTS.find((p) => p.id === 'pos-0145_dot');
  assert.ok(happyRegular, 'Expected pos-0145');
  assert.ok(happyDot, 'Expected pos-0145_dot without ID collision');
  assert.equal(happyDot?.barcode, '0145.');
  assert.equal(happyDot?.name, 'happy pants xxl retail');

  const mangTomas = INITIAL_PRODUCTS.find((p) => p.barcode === '4801668100264');
  assert.equal(mangTomas?.name, 'Mang Tomas All-Around Sarsa 325g');
  assert.equal(mangTomas?.sellingPrice, 39);

  const multiBarcodeItem = INITIAL_PRODUCTS.find((p) => p.id === 'pos-10472');
  assert.ok(multiBarcodeItem?.note?.includes('Alt:'));

  // Spot-check newly imported products_part2.csv items (including barcode collision fallback)
  const ulalammm = INITIAL_PRODUCTS.find((p) => p.id === 'pos-12013');
  assert.equal(ulalammm?.name, 'Ulalammm Puso Kong Dinuguan 85g');
  assert.equal(ulalammm?.barcode, '4806521130044');
  assert.equal(ulalammm?.sellingPrice, 16.9);

  const carloRossi = INITIAL_PRODUCTS.find((p) => p.id === 'pos-12473');
  assert.equal(carloRossi?.name, 'Carlo Rossi Red Moscato 750ml');
  assert.equal(carloRossi?.barcode, '12473');
  assert.ok(carloRossi?.note?.includes('Alt: 085000025123'));

  const luckyMeBeef = INITIAL_PRODUCTS.find((p) => p.id === 'pos-14784');
  assert.equal(luckyMeBeef?.name, 'Lucky Me Inst Ndl Beef 55g');
  assert.equal(luckyMeBeef?.barcode, '4807770270017');
  assert.equal(luckyMeBeef?.sellingPrice, 12);

  const bearBrandStrawberry = INITIAL_PRODUCTS.find((p) => p.id === 'pos-15078');
  assert.equal(bearBrandStrawberry?.name, 'BEAR BRAND MILK STRAWBERRY 300G');
  assert.equal(bearBrandStrawberry?.sellingPrice, 100.65);

  // Spot-check newly imported products_part3.csv items
  const bearBrandYogu = INITIAL_PRODUCTS.find((p) => p.id === 'pos-15079');
  assert.equal(bearBrandYogu?.name, 'Bear Brand Yogu Green Apple 110ml');
  assert.equal(bearBrandYogu?.barcode, '4800361398404');
  assert.equal(bearBrandYogu?.sellingPrice, 14.3);

  const coke15 = INITIAL_PRODUCTS.find((p) => p.id === 'pos-15448');
  assert.equal(coke15?.name, 'Coke Reg Pet Bot 1.5lit');
  assert.equal(coke15?.barcode, '4801981116072');
  assert.equal(coke15?.sellingPrice, 75);

  const caressMulti = INITIAL_PRODUCTS.find((p) => p.id === 'pos-15260');
  assert.ok(caressMulti?.note?.includes('Alt: 0800488958888'));

  // Spot-check newly imported products_part4.csv items
  const harmonyNapkin = INITIAL_PRODUCTS.find((p) => p.id === 'pos-16096');
  assert.equal(harmonyNapkin?.name, "Harmony T.Napkin Pre-Cut 2000'S");
  assert.equal(harmonyNapkin?.barcode, '4906516212915');
  assert.equal(harmonyNapkin?.sellingPrice, 86.4);

  const colgateEmptyBc = INITIAL_PRODUCTS.find((p) => p.id === 'pos-16920354812498');
  assert.equal(colgateEmptyBc?.name, 'Colgate Tpaste F-Conf Mouthwash 145ml');
  assert.equal(colgateEmptyBc?.barcode, '16920354812498');
  assert.equal(colgateEmptyBc?.sellingPrice, 93.95);

  const oishiBreadpan = INITIAL_PRODUCTS.find((p) => p.id === 'pos-17107');
  assert.equal(oishiBreadpan?.name, 'Oishi Breadpan Chz&Onion (G) 42g');
  assert.equal(oishiBreadpan?.barcode, '4800194173223');
  assert.equal(oishiBreadpan?.sellingPrice, 15);

  // Spot-check newly imported products_part5.csv items
  const oishiGarlic = INITIAL_PRODUCTS.find((p) => p.id === 'pos-17108');
  assert.equal(oishiGarlic?.name, 'Oishi Breadpan Garlic (R) 42g');
  assert.equal(oishiGarlic?.barcode, '4800194173230');
  assert.equal(oishiGarlic?.sellingPrice, 15);

  const ufcFallback = INITIAL_PRODUCTS.find((p) => p.id === 'pos-18049');
  assert.equal(ufcFallback?.name, 'Ufc Tomato Sauce 1000g');
  assert.equal(ufcFallback?.barcode, '18049');
  assert.ok(ufcFallback?.note?.includes('Alt: 014285002383'));

  const wkChamporado = INITIAL_PRODUCTS.find((p) => p.id === 'pos-18109');
  assert.equal(wkChamporado?.name, 'WHITE KING CHAMPORADO 2/227G-P');
  assert.equal(wkChamporado?.sellingPrice, 109.65);

  // Spot-check newly imported products_part6.csv items
  const whisperLong = INITIAL_PRODUCTS.find((p) => p.id === 'pos-18110');
  assert.equal(whisperLong?.name, 'Whisper Spr Cln&Dry Long W 2/8s-P');
  assert.equal(whisperLong?.barcode, '4902430730273');
  assert.equal(whisperLong?.sellingPrice, 117);

  const silverSwanFallback = INITIAL_PRODUCTS.find((p) => p.id === 'pos-19733');
  assert.equal(silverSwanFallback?.name, 'Silver Swan Uno Soysauce Bib 19l');
  assert.equal(silverSwanFallback?.barcode, '19733');
  assert.ok(silverSwanFallback?.note?.includes('Alt: 14800344005012'));

  const colgateLast = INITIAL_PRODUCTS.find((p) => p.id === 'pos-19905');
  assert.equal(colgateLast?.name, 'Colgate Tpste Cc Cment 20g');
  assert.equal(colgateLast?.barcode, '19905');
  assert.equal(colgateLast?.sellingPrice, 10);

  // Spot-check newly imported products_part7.csv items
  const palShmp = INITIAL_PRODUCTS.find((p) => p.id === 'pos-19907');
  assert.equal(palShmp?.name, 'Pal Shmp Bril Shine W 13ml');
  assert.equal(palShmp?.barcode, '8850006491133');
  assert.equal(palShmp?.sellingPrice, 4.5);

  const emperadorLast = INITIAL_PRODUCTS.find((p) => p.id === 'pos-22087');
  assert.equal(emperadorLast?.name, 'Emperador Brndy Double Light 1l');
  assert.equal(emperadorLast?.barcode, '4800142118290');
  assert.equal(emperadorLast?.sellingPrice, 185);

  // Spot-check newly imported products_part8.csv items (including barcode collision fallback)
  const jbCologne = INITIAL_PRODUCTS.find((p) => p.id === 'pos-22089');
  assert.equal(jbCologne?.name, 'Jb Cologne Bounce 125ml');
  assert.equal(jbCologne?.barcode, '4801010121244');
  assert.equal(jbCologne?.sellingPrice, 71.65);

  const silverSwan5Gal = INITIAL_PRODUCTS.find((p) => p.id === 'pos-23947');
  assert.equal(silverSwan5Gal?.name, 'Silver Swan Soysauce Bib 5gal 19l');
  assert.equal(silverSwan5Gal?.barcode, '23947');
  assert.ok(silverSwan5Gal?.note?.includes('Alt: 14800344001007'));

  const barrioFiestaLast = INITIAL_PRODUCTS.find((p) => p.id === 'pos-24111');
  assert.equal(barrioFiestaLast?.name, 'Barrio Fsta Bagoong Swt Chili 250g');
  assert.equal(barrioFiestaLast?.barcode, '4800119234466');
  assert.equal(barrioFiestaLast?.sellingPrice, 135.8);

  // Spot-check newly imported products_part9.csv items (including multi-barcode preservation)
  const barrioPb = INITIAL_PRODUCTS.find((p) => p.id === 'pos-24113');
  assert.equal(barrioPb?.name, 'Barrio Fsta Pb Creamy&Sweet 227g');
  assert.equal(barrioPb?.barcode, '4800119237603');
  assert.equal(barrioPb?.sellingPrice, 98.25);

  const royalElephant = INITIAL_PRODUCTS.find((p) => p.id === 'pos-24593');
  assert.equal(royalElephant?.name, 'Royal Elephant Sinandomeng 2kg');
  assert.equal(royalElephant?.barcode, '0745114288042');
  assert.ok(royalElephant?.note?.includes('Alt: 745114288042'));

  const masterLast = INITIAL_PRODUCTS.find((p) => p.id === 'pos-26164');
  assert.equal(masterLast?.name, 'Master F.Wash Oil Cntrl Max 12g');
  assert.equal(masterLast?.barcode, '4800888183286');
  assert.equal(masterLast?.sellingPrice, 17.9);

  // Spot-check newly imported products_part10.csv items (including empty-barcode SKU fallback)
  const skinwhiteLtn = INITIAL_PRODUCTS.find((p) => p.id === 'pos-26167');
  assert.equal(skinwhiteLtn?.name, 'Skinwhite Ltn Powervitamin 200ml');
  assert.equal(skinwhiteLtn?.barcode, '4800119240047');
  assert.equal(skinwhiteLtn?.sellingPrice, 177.25);

  const symbolScanner = INITIAL_PRODUCTS.find((p) => p.id === 'pos-26273');
  assert.equal(symbolScanner?.name, "Symbol Barcode Scanner Ds9308 1'S");
  assert.equal(symbolScanner?.barcode, '26273');
  assert.equal(symbolScanner?.sellingPrice, 10732.8);

  const cskCondLast = INITIAL_PRODUCTS.find((p) => p.id === 'pos-28093');
  assert.equal(cskCondLast?.name, 'Csk Cond 3kertn Ult Rpr&Shn G 340ml');
  assert.equal(cskCondLast?.barcode, '4800888206107');
  assert.equal(cskCondLast?.sellingPrice, 342.7);

  // Spot-check newly imported products_part11.csv items (including barcode collision fallback)
  const cskPart11First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-28095');
  assert.equal(cskPart11First?.name, 'Csk Cond 3krtn Ult H.Def Grn 340ml');
  assert.equal(cskPart11First?.barcode, '4800888220943');
  assert.equal(cskPart11First?.sellingPrice, 342.7);

  const camelBoxFallback = INITIAL_PRODUCTS.find((p) => p.id === 'pos-29811');
  assert.equal(camelBoxFallback?.name, 'Camel Yellow Box 20s');
  assert.equal(camelBoxFallback?.barcode, '29811');
  assert.ok(camelBoxFallback?.note?.includes('Alt: 40329055'));

  const novaPart11Last = INITIAL_PRODUCTS.find((p) => p.id === 'pos-30096');
  assert.equal(novaPart11Last?.name, '67730 Nova Greens Swt Corn(Y)40g');
  assert.equal(novaPart11Last?.barcode, '4800016677304');
  assert.equal(novaPart11Last?.sellingPrice, 17.75);

  // Spot-check newly imported products_part12.csv items (including SC/PWD tag & collision fallback)
  const novaPart12First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-30098');
  assert.equal(novaPart12First?.name, '67727 Nova Greens Swt Corn(Y)78g');
  assert.equal(novaPart12First?.barcode, '4800016677274');
  assert.equal(novaPart12First?.sellingPrice, 37.6);

  const bearBrand840Fallback = INITIAL_PRODUCTS.find((p) => p.id === 'pos-31910');
  assert.equal(bearBrand840Fallback?.name, 'Bear Brand Milk W/Iron 840g-P');
  assert.equal(bearBrand840Fallback?.barcode, '31910');
  assert.ok(bearBrand840Fallback?.note?.includes('Alt: 4800361426428'));
  assert.ok(bearBrand840Fallback?.note?.includes('SC/PWD eligible'));

  const knickPart12Last = INITIAL_PRODUCTS.find((p) => p.id === 'pos-32140');
  assert.equal(knickPart12Last?.name, 'Knick Knacks Milk 10/21g-P');
  assert.equal(knickPart12Last?.barcode, '4806533320181');
  assert.equal(knickPart12Last?.sellingPrice, 85);

  // Spot-check newly imported products_part13.csv items (including SKU-prefix collision fallback & control-char sanitization)
  const knickPart13First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-32142');
  assert.equal(knickPart13First?.name, 'Knick Knacks Milk 10/21g-P');
  assert.equal(knickPart13First?.barcode, '4806533320204');
  assert.equal(knickPart13First?.sellingPrice, 84.55);

  const mightyBlueSkuFallback = INITIAL_PRODUCTS.find((p) => p.id === 'pos-4032900145211');
  assert.equal(mightyBlueSkuFallback?.name, 'mighty blue');
  assert.equal(mightyBlueSkuFallback?.barcode, 'SKU-4032900145211');
  assert.ok(mightyBlueSkuFallback?.note?.includes('Alt: 4032900145211'));

  const empressClean = INITIAL_PRODUCTS.find((p) => p.id === 'pos-33316');
  assert.equal(empressClean?.name, 'Empress Shmp Lng&Hlthy G 11+1/21ml');

  const dmPart13Last = INITIAL_PRODUCTS.find((p) => p.id === 'pos-4800024575210');
  assert.equal(dmPart13Last?.name, 'Dm Fruitastic Jce 4 Seasons 240ml');
  assert.equal(dmPart13Last?.barcode, '4800024575210');
  assert.equal(dmPart13Last?.sellingPrice, 9.5);

  // Spot-check newly imported Parts 14–18 items & verify duplicates kept the NEW entry
  const part14First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-4800024575586');
  assert.equal(part14First?.name, 'Dm Ketchup Tomato 320g-P');
  assert.equal(part14First?.barcode, '4800024575586');
  assert.equal(part14First?.sellingPrice, 30.65);

  const part15First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-4806507669117');
  assert.equal(part15First?.name, 'calypso pack  mic 500ml');
  assert.equal(part15First?.sellingPrice, 10);

  const part16First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-7493');
  assert.equal(part16First?.name, 'Baygon M.Insect Spray Kb Ref100ml');
  assert.equal(part16First?.barcode, '4801234111069');
  assert.equal(part16First?.sellingPrice, 78.2);

  const part17First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-8666');
  assert.equal(part17First?.name, 'Nestogen Two Fonmlk 6-12mos 135g');
  assert.equal(part17First?.barcode, '4800361378390');
  assert.equal(part17First?.sellingPrice, 87);

  const part18First = INITIAL_PRODUCTS.find((p) => p.id === 'pos-9760');
  assert.equal(part18First?.name, 'Modess C.Soft Reg Maxi W 32/1s');
  assert.equal(part18First?.barcode, '4801010340737');
  assert.equal(part18First?.sellingPrice, 149);

  const part18Last = INITIAL_PRODUCTS.find((p) => p.id === 'pos-X');
  assert.equal(part18Last?.name, 'nissin stick wafer chocolate');
  assert.equal(part18Last?.sellingPrice, 9);

  // Duplicate replacement verification ("if there are any duplicate keep the new one"):
  // 1) Part 14 replaced older Part 11 item pos-28631 for barcode 4800030270208
  const oatsNew = INITIAL_PRODUCTS.find((p) => p.barcode === '4800030270208');
  assert.equal(oatsNew?.id, 'pos-4800030270208');
  assert.equal(oatsNew?.name, 'Aust Hrvst Oat Quick Cook 3/500+50g-P');
  assert.equal(oatsNew?.sellingPrice, 70);
  assert.equal(INITIAL_PRODUCTS.some((p) => p.id === 'pos-28631'), false);

  // 2) Part 17 replaced earlier Part 14 item pos-4800361393669 for barcode 4800361393669
  const nescafeNew = INITIAL_PRODUCTS.find((p) => p.barcode === '4800361393669');
  assert.equal(nescafeNew?.id, 'pos-9588');
  assert.equal(nescafeNew?.name, 'Nescafe Cof Classic 185g(170g)');
  assert.equal(INITIAL_PRODUCTS.some((p) => p.id === 'pos-4800361393669'), false);

  // 3) Part 16 replaced earlier Part 14 item pos-4800361348607 for barcode 4800361348607
  const nestogenNew = INITIAL_PRODUCTS.find((p) => p.barcode === '4800361348607');
  assert.equal(nestogenNew?.id, 'pos-8665');
  assert.equal(nestogenNew?.name, 'Nestogen One Infmlk 0-6mos 340g');
  assert.equal(INITIAL_PRODUCTS.some((p) => p.id === 'pos-4800361348607'), false);
});

test('mergeStoreCatalogWithImports preserves custom existing items while removing untouched placeholders', () => {
  const existingStoreProducts: Product[] = [
    {
      id: 'prod-1001',
      barcode: '1001',
      name: 'Metallic Hologram Gift Wrapper (Roll)',
      category: 'Wrappers',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 45,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'custom-camel',
      barcode: '40329055',
      name: 'Camel Yellow',
      category: 'Snacks',
      capitalPrice: 0,
      sellingPrice: 9,
      stock: 40,
      note: '',
      updatedAt: '2026-11-10T08:00:00.000Z',
    },
    {
      id: 'custom-wilkins',
      barcode: '4801981126866',
      name: 'wilkins pure 330 ml',
      category: 'Beverages',
      capitalPrice: 0,
      sellingPrice: 15,
      stock: 20,
      note: '',
      updatedAt: '2026-11-10T08:00:00.000Z',
    },
  ];

  const merged = mergeStoreCatalogWithImports(existingStoreProducts, INITIAL_PRODUCTS);
  // Legacy prod-1001 dropped, custom Camel & Wilkins kept (matching 40329055 and 4801981126866), plus remaining imported items
  assert.equal(merged.some((p) => p.id === 'prod-1001'), false);
  const keptCamel = merged.find((p) => p.barcode === '40329055');
  assert.equal(keptCamel?.id, 'custom-camel');
  assert.equal(keptCamel?.sellingPrice, 9);
  assert.equal(keptCamel?.category, 'Cigarettes');
  const keptWilkins = merged.find((p) => p.barcode === '4801981126866');
  assert.equal(keptWilkins?.id, 'custom-wilkins');
  assert.equal(merged.length, 17016);
});

test('deduplicateCatalogKeepLatest and mergeCatalogKeepNewBatch keep newer duplicates while preserving unrelated custom items', () => {
  const deduped = deduplicateCatalogKeepLatest([
    {
      id: 'pos-old-id',
      barcode: '4800030270208',
      name: 'Old Oats',
      category: 'General Merchandise',
      capitalPrice: 0,
      sellingPrice: 75.1,
      stock: 5,
      note: '',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'pos-same-id',
      barcode: '111111',
      name: 'Old Same ID',
      category: 'General Merchandise',
      capitalPrice: 0,
      sellingPrice: 10,
      stock: 1,
      note: '',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'pos-new-id',
      barcode: '4800030270208',
      name: 'New Oats',
      category: 'General Merchandise',
      capitalPrice: 0,
      sellingPrice: 70,
      stock: 0,
      note: '',
      updatedAt: '2026-12-09T00:00:00.000Z',
    },
    {
      id: 'pos-same-id',
      barcode: '222222',
      name: 'New Same ID',
      category: 'General Merchandise',
      capitalPrice: 0,
      sellingPrice: 20,
      stock: 3,
      note: '',
      updatedAt: '2026-12-09T00:00:00.000Z',
    },
  ]);

  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].id, 'pos-new-id');
  assert.equal(deduped[0].name, 'New Oats');
  assert.equal(deduped[0].sellingPrice, 70);
  assert.equal(deduped[1].id, 'pos-same-id');
  assert.equal(deduped[1].name, 'New Same ID');
  assert.equal(deduped[1].barcode, '222222');

  // Simulate upgrading a live cloud store that still has old pos-28631 + custom Camel Yellow
  const liveStore: Product[] = [
    {
      id: 'custom-camel',
      barcode: '40329055',
      name: 'Camel Yellow',
      category: 'Cigarettes',
      capitalPrice: 0,
      sellingPrice: 9,
      stock: 40,
      note: '',
      updatedAt: '2026-11-10T08:00:00.000Z',
    },
    {
      id: 'pos-28631',
      barcode: '4800030270208',
      name: 'Aust Harvest Oats Q.Cook 500g',
      category: 'General Merchandise',
      capitalPrice: 0,
      sellingPrice: 75.1,
      stock: 1,
      note: 'Stock No: 28631',
      updatedAt: '2026-11-23T00:00:00.000Z',
    },
  ];
  const upgraded = mergeCatalogKeepNewBatch(
    liveStore,
    INITIAL_PRODUCTS,
    PAST_POS_PART14_TO_18_PRODUCTS
  );
  assert.equal(upgraded.length, 17016);
  // Custom Camel Yellow is untouched
  assert.equal(upgraded.find((p) => p.barcode === '40329055')?.id, 'custom-camel');
  assert.equal(upgraded.find((p) => p.barcode === '40329055')?.sellingPrice, 9);
  // Old pos-28631 was replaced by new Part 14 item pos-4800030270208
  assert.equal(upgraded.some((p) => p.id === 'pos-28631'), false);
  const upgradedOats = upgraded.find((p) => p.barcode === '4800030270208');
  assert.equal(upgradedOats?.id, 'pos-4800030270208');
  assert.equal(upgradedOats?.sellingPrice, 70);
});

test('parsePastPosCsv parses standard Past POS CSV rows, preserves alternate barcodes, and avoids collisions', () => {
  const sampleCsv = [
    'Stock_No,Name,Cost,Retail_Price,Quantity,Barcodes,Tags,Taxes,Tax_Exempt,Description,Enable_Decimal,Enable_Open_Price,Disable_Discount,Disable_Inventory,Supplier_Name,Supplier_List,Category_Name,Subcategory_Name,Status',
    '"5001","Lucky Me Pancit Canton Calamansi","12.00","16.50","25","4807770279901,4807770279999","sc/pwd","","","","","","","","","","","","Active"',
    '"5001.","Special Dot Item","0","10.00","5","","","","","","No","No","No","No","","","","","Active"',
  ].join('\n');

  const parsed = parsePastPosCsv(sampleCsv, INITIAL_PRODUCTS);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'pos-5001');
  assert.equal(parsed[0].barcode, '4807770279901');
  assert.equal(parsed[0].sellingPrice, 16.5);
  assert.equal(parsed[0].capitalPrice, 0);
  assert.equal(parsed[0].category, 'Groceries & Canned');
  assert.ok(parsed[0].note?.includes('Alt: 4807770279999'));
  assert.ok(parsed[0].note?.includes('SC/PWD eligible'));

  assert.equal(parsed[1].id, 'pos-5001_dot');
  assert.equal(parsed[1].barcode, '5001.');
});

test('calculateCartTotals computes subtotal, discount, grand total, and net profit accurately', () => {
  const items: CartItem[] = [
    {
      productId: 'prod-1001',
      barcode: '1001',
      name: 'Metallic Wrapper',
      category: 'Wrappers',
      unitPrice: 15,
      originalSellingPrice: 15,
      capitalPrice: 10,
      quantity: 4, // 60 selling, 40 capital
      currentStock: 45,
    },
    {
      productId: 'prod-1002',
      barcode: '1002',
      name: 'Satin Ribbon',
      category: 'Gift Items',
      unitPrice: 15,
      originalSellingPrice: 15,
      capitalPrice: 10,
      quantity: 2, // 30 selling, 20 capital
      currentStock: 60,
    },
  ];

  const totals = calculateCartTotals(items, 5);
  assert.equal(totals.totalItems, 6);
  assert.equal(totals.subtotal, 90);
  assert.equal(totals.discountApplied, 5);
  assert.equal(totals.grandTotal, 85);
  assert.equal(totals.totalCapital, 60);
  assert.equal(totals.netProfit, 25);
});

test('computeCheckoutSettlement handles Cash exact, overpayment, and short-payment split to Utang', () => {
  const overpaid = computeCheckoutSettlement({
    grandTotal: 150,
    paymentType: 'CASH',
    amountPaidInput: 200,
    splitRemainderToUtang: false,
    customerName: '',
  });
  assert.equal(overpaid.canCompleteSale, true);
  assert.equal(overpaid.changeGiven, 50);
  assert.equal(overpaid.cashCollected, 150);
  assert.equal(overpaid.utangBalanceAdded, 0);

  const shortBlocked = computeCheckoutSettlement({
    grandTotal: 150,
    paymentType: 'CASH',
    amountPaidInput: 100,
    splitRemainderToUtang: false,
    customerName: '',
  });
  assert.equal(shortBlocked.canCompleteSale, false);
  assert.equal(shortBlocked.isShortPayment, true);

  const shortSplit = computeCheckoutSettlement({
    grandTotal: 150,
    paymentType: 'CASH',
    amountPaidInput: 100,
    splitRemainderToUtang: true,
    customerName: 'Aling Nena',
  });
  assert.equal(shortSplit.canCompleteSale, true);
  assert.equal(shortSplit.cashCollected, 100);
  assert.equal(shortSplit.utangBalanceAdded, 50);
  assert.equal(shortSplit.changeGiven, 0);
});

test('computeCheckoutSettlement handles Utang with downpayment and requires customer name', () => {
  const missingName = computeCheckoutSettlement({
    grandTotal: 120,
    paymentType: 'UTANG',
    amountPaidInput: 20,
    splitRemainderToUtang: false,
    customerName: '   ',
  });
  assert.equal(missingName.canCompleteSale, false);

  const validUtang = computeCheckoutSettlement({
    grandTotal: 120,
    paymentType: 'UTANG',
    amountPaidInput: 20,
    splitRemainderToUtang: false,
    customerName: 'Mang Kanor',
  });
  assert.equal(validUtang.canCompleteSale, true);
  assert.equal(validUtang.cashCollected, 20);
  assert.equal(validUtang.utangBalanceAdded, 100);
});

test('calculateProductProfit and findDuplicateBarcode work properly', () => {
  const profit = calculateProductProfit(15, 10);
  assert.equal(profit.unitProfit, 5);
  assert.equal(profit.marginPercent, 33.33);
  assert.equal(profit.isBelowCapital, false);

  const loss = calculateProductProfit(8, 10);
  assert.equal(loss.isBelowCapital, true);

  const dup = findDuplicateBarcode(INITIAL_PRODUCTS, '40329055');
  assert.equal(dup?.id, 'cig-camel-yellow-stk');

  const nextSku = generateNextSku(INITIAL_PRODUCTS);
  assert.equal(nextSku, '787655');
});

test('aggregateCustomerUtang and computeDailyDrawerMetrics reconcile sales, opening float, expenses, and payments', () => {
  const sales: SaleTransaction[] = [
    {
      id: 'sale-1',
      receiptNo: generateReceiptNumber(1, new Date('2026-11-02T10:00:00Z')),
      createdAt: '2026-11-02T10:00:00.000Z',
      items: [],
      totalItems: 3,
      subtotal: 45,
      discount: 0,
      grandTotal: 45,
      totalCapital: 30,
      netProfit: 15,
      paymentType: 'CASH',
      amountTendered: 50,
      cashCollected: 45,
      gcashCollected: 0,
      changeGiven: 5,
      utangAmount: 0,
      splitToUtang: false,
      voided: false,
    },
    {
      id: 'sale-2',
      receiptNo: '#FGS-2026-0002',
      createdAt: '2026-11-02T11:00:00.000Z',
      items: [],
      totalItems: 4,
      subtotal: 60,
      discount: 0,
      grandTotal: 60,
      totalCapital: 40,
      netProfit: 20,
      paymentType: 'UTANG',
      amountTendered: 10,
      cashCollected: 10,
      gcashCollected: 0,
      changeGiven: 0,
      utangAmount: 50,
      splitToUtang: false,
      customerName: 'Elena Cruz',
      voided: false,
    },
  ];

  const payments: UtangPaymentTransaction[] = [
    {
      id: 'pay-1',
      receiptNo: '#UTG-2026-0001',
      createdAt: '2026-11-02T12:00:00.000Z',
      customerName: 'elena cruz',
      paymentMethod: 'CASH',
      previousBalance: 50,
      amountPaid: 20,
      remainingBalance: 30,
    },
  ];

  const ledger = aggregateCustomerUtang(sales, payments);
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].currentBalance, 30);
  assert.equal(ledger[0].totalUtangIssued, 50);
  assert.equal(ledger[0].totalUtangPaid, 20);

  const metrics = computeDailyDrawerMetrics(sales, payments);
  assert.equal(metrics.expectedCashInDrawer, 75);
  assert.equal(metrics.newUtangIssuedToday, 50);
  assert.equal(metrics.realizedNetProfit, 35);
  assert.equal(formatPHP(metrics.expectedCashInDrawer), '₱75.00');

  const refDate = new Date('2026-11-02T15:00:00.000Z');
  const dailySeries = computeDailySalesSeries(sales, payments, 7, refDate);
  assert.equal(dailySeries.length, 7);
  const todayBucket = dailySeries[dailySeries.length - 1];
  assert.equal(todayBucket.grossSales, 105);
  assert.equal(todayBucket.netProfit, 35);
  assert.equal(todayBucket.cashCollected, 75);
  assert.equal(todayBucket.utangIssued, 50);
  assert.equal(todayBucket.transactionsCount, 2);

  const weeklySeries = computeWeeklySalesSeries(sales, payments, 6, refDate);
  assert.equal(weeklySeries.length, 6);
  const thisWeekBucket = weeklySeries[weeklySeries.length - 1];
  assert.equal(thisWeekBucket.grossSales, 105);
  assert.equal(thisWeekBucket.netProfit, 35);
  assert.equal(thisWeekBucket.cashCollected, 75);
});

test('generateSevenDayStoreSimulation produces 7 full days of opening-to-closing operations', () => {
  const refDate = new Date('2026-11-02T16:00:00.000Z');
  const sim = generateSevenDayStoreSimulation(refDate);

  assert.equal(sim.shifts.length, 7);
  assert.ok(sim.sales.length >= 12);
  assert.equal(sim.utangPayments.length, 3);
  assert.equal(sim.adjustments.length, 3);

  // Verify every single day in the 7-day series has active sales
  const dailySeries = computeDailySalesSeries(
    sim.sales,
    sim.utangPayments,
    7,
    refDate,
    sim.adjustments
  );
  assert.equal(dailySeries.length, 7);
  for (const dayBucket of dailySeries) {
    assert.ok(
      dayBucket.grossSales > 0,
      `Expected positive sales on ${dayBucket.key}, got ${dayBucket.grossSales}`
    );
  }

  // Verify customer Utang ledger after 7 days:
  // Aling Nena: +75 (Day 2) - 45 paid (Day 3) + 40 split (Day 7) = 70 owing
  // Mang Kanor: +40 (Day 3) - 40 paid (Day 6) = 0 owing
  // Elena Cruz: +100 (Day 5) - 40 paid (Day 6) = 60 owing
  const ledger = aggregateCustomerUtang(sim.sales, sim.utangPayments);
  const nena = ledger.find((c) => c.normalizedName === 'aling nena');
  const kanor = ledger.find((c) => c.normalizedName === 'mang kanor');
  const elena = ledger.find((c) => c.normalizedName === 'elena cruz');

  assert.equal(nena?.currentBalance, 70);
  assert.equal(kanor?.currentBalance, 0);
  assert.equal(elena?.currentBalance, 60);

  // Verify Today's (Day 7) cash drawer reconciliation including 1000 opening float & 35 expense
  const todayKey = formatLocalDateKey(refDate);
  const todayMetrics = computeDailyDrawerMetrics(
    sim.sales,
    sim.utangPayments,
    todayKey,
    sim.shifts,
    sim.adjustments
  );
  assert.equal(todayMetrics.openingFloat, 1000);
  assert.equal(todayMetrics.cashSalesToday, 110); // 90 cash + 20 split cash
  assert.equal(todayMetrics.expenseOutAdjustments, 35);
  assert.equal(todayMetrics.expectedCashInDrawer, 1075); // 1000 + 110 - 35
});

test('isValidDeviceAccessPassword and isValidOwnerPassword validate credentials accurately', async () => {
  const { isValidDeviceAccessPassword, isValidOwnerPassword, detectReadableDeviceName } = await import('./posLogic');
  assert.equal(isValidDeviceAccessPassword('/Calibara0911'), true);
  assert.equal(isValidDeviceAccessPassword('  /Calibara0911  '), true);
  assert.equal(isValidDeviceAccessPassword('Calibara0911'), true);
  assert.equal(isValidDeviceAccessPassword('calibara0911'), false);
  assert.equal(isValidDeviceAccessPassword('wrongpass'), false);
  assert.equal(isValidDeviceAccessPassword(''), false);

  assert.equal(isValidOwnerPassword('Jumong23'), true);
  assert.equal(isValidOwnerPassword('  Jumong23  '), true);
  assert.equal(isValidOwnerPassword('jumong23'), false);
  assert.equal(isValidOwnerPassword('/Calibara0911'), false);
  assert.equal(isValidOwnerPassword(''), false);

  assert.equal(
    detectReadableDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'),
    'Windows PC · Chrome'
  );
  assert.equal(
    detectReadableDeviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'),
    'Android Phone · Chrome'
  );
});

test('computeUtangVoidOrRemove handles single sale void/remove, customer Utang clearing, and payment removal', async () => {
  const { computeUtangVoidOrRemove } = await import('./posLogic');
  const baseProducts = [
    {
      id: 'p1',
      barcode: '111',
      name: 'Nescafe Twin Pack',
      category: 'Beverages',
      capitalPrice: 12,
      sellingPrice: 15,
      stock: 10,
      note: '',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];
  const baseSales = [
    {
      id: 'sale-utg-1',
      receiptNo: '#FGS-2026-0001',
      createdAt: '2026-12-05T10:00:00.000Z',
      items: [
        {
          productId: 'p1',
          barcode: '111',
          name: 'Nescafe Twin Pack',
          category: 'Beverages',
          capitalPrice: 12,
          originalSellingPrice: 15,
          unitPrice: 15,
          quantity: 4,
          currentStock: 10,
        },
      ],
      totalItems: 4,
      subtotal: 60,
      discount: 0,
      grandTotal: 60,
      totalCapital: 48,
      netProfit: 12,
      paymentType: 'UTANG' as const,
      amountTendered: 0,
      cashCollected: 0,
      gcashCollected: 0,
      changeGiven: 0,
      utangAmount: 60,
      splitToUtang: false,
      customerName: 'Aling Nena',
      voided: false,
    },
    {
      id: 'sale-utg-2',
      receiptNo: '#FGS-2026-0002',
      createdAt: '2026-12-06T10:00:00.000Z',
      items: [
        {
          productId: 'p1',
          barcode: '111',
          name: 'Nescafe Twin Pack',
          category: 'Beverages',
          capitalPrice: 12,
          originalSellingPrice: 15,
          unitPrice: 15,
          quantity: 2,
          currentStock: 10,
        },
      ],
      totalItems: 2,
      subtotal: 30,
      discount: 0,
      grandTotal: 30,
      totalCapital: 24,
      netProfit: 6,
      paymentType: 'UTANG' as const,
      amountTendered: 0,
      cashCollected: 0,
      gcashCollected: 0,
      changeGiven: 0,
      utangAmount: 30,
      splitToUtang: false,
      customerName: 'Mang Kanor',
      voided: false,
    },
  ];
  const basePayments = [
    {
      id: 'utgpay-1',
      receiptNo: '#UTG-2026-0001',
      createdAt: '2026-12-06T12:00:00.000Z',
      customerName: 'Aling Nena',
      paymentMethod: 'CASH' as const,
      previousBalance: 60,
      amountPaid: 20,
      remainingBalance: 40,
    },
  ];

  // 1. Void single Utang sale restores stock and voids only that sale
  const voidSaleRes = computeUtangVoidOrRemove(
    { products: baseProducts, sales: baseSales, utangPayments: basePayments },
    { kind: 'SALE', saleId: 'sale-utg-2', mode: 'VOID', restoreStock: true },
    '2026-12-09T10:00:00.000Z'
  );
  assert.equal(voidSaleRes.changed, true);
  assert.equal(voidSaleRes.nextProducts[0].stock, 12);
  assert.equal(voidSaleRes.upsertSales.length, 1);
  assert.equal(voidSaleRes.upsertSales[0].voided, true);
  assert.equal(voidSaleRes.deleteSaleIds.length, 0);
  const afterVoidKanor = aggregateCustomerUtang(
    voidSaleRes.nextSales,
    voidSaleRes.nextUtangPayments
  );
  assert.equal(afterVoidKanor.find((c) => c.normalizedName === 'mang kanor'), undefined);
  assert.equal(afterVoidKanor.find((c) => c.normalizedName === 'aling nena')?.currentBalance, 40);

  // 2. Remove single Utang sale permanently without restoring stock
  const removeNoRestore = computeUtangVoidOrRemove(
    { products: baseProducts, sales: baseSales, utangPayments: basePayments },
    { kind: 'SALE', saleId: 'sale-utg-2', mode: 'REMOVE', restoreStock: false }
  );
  assert.equal(removeNoRestore.nextProducts[0].stock, 10);
  assert.deepEqual(removeNoRestore.deleteSaleIds, ['sale-utg-2']);
  assert.equal(removeNoRestore.nextSales.length, 1);

  // 3. Void entire customer Utang account clears both Utang sales and linked payments, leaving other customers intact
  const voidCustomerRes = computeUtangVoidOrRemove(
    { products: baseProducts, sales: baseSales, utangPayments: basePayments },
    {
      kind: 'CUSTOMER',
      normalizedName: 'aling nena',
      customerName: 'Aling Nena',
      mode: 'VOID',
      restoreStock: true,
    }
  );
  assert.equal(voidCustomerRes.changed, true);
  assert.equal(voidCustomerRes.nextProducts[0].stock, 14);
  assert.equal(voidCustomerRes.upsertSales.length, 1);
  assert.deepEqual(voidCustomerRes.deleteUtangPaymentIds, ['utgpay-1']);
  const afterVoidNena = aggregateCustomerUtang(
    voidCustomerRes.nextSales,
    voidCustomerRes.nextUtangPayments
  );
  assert.equal(afterVoidNena.length, 1);
  assert.equal(afterVoidNena[0].normalizedName, 'mang kanor');

  // 4. Remove single Utang payment restores customer balance back to full amount
  const removePayRes = computeUtangVoidOrRemove(
    { products: baseProducts, sales: baseSales, utangPayments: basePayments },
    { kind: 'PAYMENT', paymentId: 'utgpay-1' }
  );
  assert.equal(removePayRes.changed, true);
  assert.deepEqual(removePayRes.deleteUtangPaymentIds, ['utgpay-1']);
  const afterRemovePay = aggregateCustomerUtang(
    removePayRes.nextSales,
    removePayRes.nextUtangPayments
  );
  assert.equal(afterRemovePay.find((c) => c.normalizedName === 'aling nena')?.currentBalance, 60);
});

test('computeCatalogDelta and applyCatalogDelta compactly serialize & reconstruct edits, additions, and deletions across 17,016 products', async () => {
  const { computeCatalogDelta, applyCatalogDelta } = await import('./posLogic');

  // Untouched baseline produces zero overrides & zero deletions
  const emptyDelta = computeCatalogDelta(INITIAL_PRODUCTS, INITIAL_PRODUCTS);
  assert.equal(emptyDelta.productOverrides.length, 0);
  assert.equal(emptyDelta.deletedProductIds.length, 0);

  // Edit 1 baseline item, add 1 custom item, and delete 1 baseline item
  const editedTarget = INITIAL_PRODUCTS[0];
  const deletedTarget = INITIAL_PRODUCTS[1];
  const customItem: Product = {
    id: 'custom-pos-999',
    barcode: '999888777666',
    name: 'Custom Store Ribbon Set',
    category: 'Gift Items',
    capitalPrice: 20,
    sellingPrice: 35,
    stock: 12,
    note: 'Holiday batch',
    updatedAt: '2026-12-09T12:00:00.000Z',
  };

  const mutatedProducts: Product[] = [
    customItem,
    { ...editedTarget, sellingPrice: 99.5, stock: 42 },
    ...INITIAL_PRODUCTS.slice(2),
  ];

  const delta = computeCatalogDelta(mutatedProducts, INITIAL_PRODUCTS);
  assert.equal(delta.productOverrides.length, 2);
  assert.deepEqual(delta.deletedProductIds, [deletedTarget.id]);

  // Reconstruct full catalog from baseline + compact delta
  const restored = applyCatalogDelta(
    INITIAL_PRODUCTS,
    delta.productOverrides,
    delta.deletedProductIds
  );
  assert.equal(restored.length, INITIAL_PRODUCTS.length); // +1 added, -1 deleted
  assert.equal(restored[0].id, customItem.id);
  assert.equal(restored[0].sellingPrice, 35);
  assert.equal(restored.some((p) => p.id === deletedTarget.id), false);
  const restoredEdited = restored.find((p) => p.id === editedTarget.id);
  assert.equal(restoredEdited?.sellingPrice, 99.5);
  assert.equal(restoredEdited?.stock, 42);
});

test('getAllRecordedDaysSummary discovers every historical transaction day without 7-day truncation', async () => {
  const { getAllRecordedDaysSummary } = await import('./posLogic');
  const refDate = new Date(2026, 11, 11, 14, 0, 0); // 2026-12-11
  const oldSaleDate = new Date(2026, 9, 27, 10, 30, 0); // 2026-10-27 (45 days ago)
  const midSaleDate = new Date(2026, 10, 15, 13, 15, 0); // 2026-11-15 (26 days ago)

  const sales: SaleTransaction[] = [
    {
      id: 'sale-old-1',
      receiptNo: '#FGS-2026-0001',
      createdAt: oldSaleDate.toISOString(),
      items: [],
      totalItems: 2,
      subtotal: 120,
      discount: 0,
      grandTotal: 120,
      totalCapital: 80,
      netProfit: 40,
      paymentType: 'CASH',
      amountTendered: 120,
      cashCollected: 120,
      gcashCollected: 0,
      changeGiven: 0,
      utangAmount: 0,
      splitToUtang: false,
      voided: false,
    },
    {
      id: 'sale-mid-1',
      receiptNo: '#FGS-2026-0002',
      createdAt: midSaleDate.toISOString(),
      items: [],
      totalItems: 1,
      subtotal: 85,
      discount: 0,
      grandTotal: 85,
      totalCapital: 50,
      netProfit: 35,
      paymentType: 'GCASH',
      amountTendered: 85,
      cashCollected: 0,
      gcashCollected: 85,
      changeGiven: 0,
      utangAmount: 0,
      splitToUtang: false,
      voided: false,
    },
  ];

  const days = getAllRecordedDaysSummary(sales, [], [], [], refDate);
  assert.equal(days.length, 3);
  assert.deepEqual(
    days.map((d) => d.dateKey),
    ['2026-12-11', '2026-11-15', '2026-10-27']
  );
  assert.equal(days[0].isToday, true);
  assert.equal(days[2].grossSales, 120);
  assert.equal(days[2].cashCollected, 120);
  assert.equal(days[1].gcashCollected, 85);
});

test('computeHourlyCashTimeline & upsertAutoHourlySnapshot compute Opening + 12PM/1PM running cash in hand and preserve manual checks', async () => {
  const {
    computeHourlyCashTimeline,
    upsertAutoHourlySnapshot,
    buildTransactionsCsv,
    buildHourlyAuditCsv,
  } = await import('./posLogic');

  const dateKey = '2026-12-11';
  const dt1130 = new Date(2026, 11, 11, 11, 30, 0).toISOString();
  const dt1215 = new Date(2026, 11, 11, 12, 15, 0).toISOString();
  const dt1240 = new Date(2026, 11, 11, 12, 40, 0).toISOString();
  const dt1310 = new Date(2026, 11, 11, 13, 10, 0).toISOString();

  const sales: SaleTransaction[] = [
    {
      id: 'h-sale-1',
      receiptNo: '#FGS-2026-0101',
      createdAt: dt1130,
      items: [],
      totalItems: 3,
      subtotal: 250,
      discount: 0,
      grandTotal: 250,
      totalCapital: 150,
      netProfit: 100,
      paymentType: 'CASH',
      amountTendered: 250,
      cashCollected: 250,
      gcashCollected: 0,
      changeGiven: 0,
      utangAmount: 0,
      splitToUtang: false,
      voided: false,
    },
    {
      id: 'h-sale-2',
      receiptNo: '#FGS-2026-0102',
      createdAt: dt1215,
      items: [],
      totalItems: 4,
      subtotal: 300,
      discount: 0,
      grandTotal: 300,
      totalCapital: 200,
      netProfit: 100,
      paymentType: 'CASH',
      amountTendered: 300,
      cashCollected: 300,
      gcashCollected: 0,
      changeGiven: 0,
      utangAmount: 0,
      splitToUtang: false,
      voided: false,
    },
    {
      id: 'h-sale-3',
      receiptNo: '#FGS-2026-0103',
      createdAt: dt1215,
      items: [],
      totalItems: 1,
      subtotal: 50,
      discount: 0,
      grandTotal: 50,
      totalCapital: 30,
      netProfit: 20,
      paymentType: 'GCASH',
      amountTendered: 50,
      cashCollected: 0,
      gcashCollected: 50,
      changeGiven: 0,
      utangAmount: 0,
      splitToUtang: false,
      voided: false,
    },
  ];

  const utangPayments: UtangPaymentTransaction[] = [
    {
      id: 'h-pay-1',
      receiptNo: '#UTG-2026-0050',
      createdAt: dt1310,
      customerName: 'Aling Nena',
      paymentMethod: 'CASH',
      previousBalance: 100,
      amountPaid: 100,
      remainingBalance: 0,
    },
  ];

  const adjustments = [
    {
      id: 'h-adj-1',
      createdAt: dt1240,
      type: 'EXPENSE_OUT' as const,
      amount: 40,
      reason: 'Plastic bags',
    },
  ];

  const shift = {
    dateKey,
    openingFloat: 1000,
    openedAt: new Date(2026, 11, 11, 8, 0, 0).toISOString(),
    hourlySnapshots: [
      {
        id: 'manual-2026-12-11-h12-1',
        hour: 12,
        recordedAt: new Date(2026, 11, 11, 12, 58, 0).toISOString(),
        source: 'MANUAL' as const,
        openingFloat: 1000,
        cashMadeThisHour: 260,
        gcashThisHour: 50,
        grossSalesThisHour: 350,
        expensesThisHour: 40,
        expectedCashInHand: 1510,
        actualCashCounted: 1460,
        variance: -50,
        cashierName: 'Cashier A',
        note: '1PM spot check',
      },
    ],
  };

  const timeline = computeHourlyCashTimeline({
    dateKey,
    sales,
    utangPayments,
    adjustments,
    shift,
    now: new Date(2026, 11, 11, 14, 0, 0),
    showAll24Hours: true,
  });

  const opening = timeline.find((r) => r.hour === -1)!;
  const hr11 = timeline.find((r) => r.hour === 11)!; // 11:00 AM - 12:00 PM (As of 12:00 PM)
  const hr12 = timeline.find((r) => r.hour === 12)!; // 12:00 PM - 1:00 PM (As of 1:00 PM)
  const hr13 = timeline.find((r) => r.hour === 13)!; // 1:00 PM - 2:00 PM (As of 2:00 PM)

  assert.equal(opening.expectedCashInHand, 1000);
  assert.equal(hr11.netCashInHour, 250);
  assert.equal(hr11.expectedCashInHand, 1250);
  assert.equal(hr12.netCashInHour, 260); // 300 cash - 40 expense
  assert.equal(hr12.gcashInHour, 50);
  assert.equal(hr12.grossSalesInHour, 350);
  assert.equal(hr12.expectedCashInHand, 1510);
  assert.equal(hr12.latestManualSnapshot?.variance, -50);
  assert.equal(hr13.netCashInHour, 100);
  assert.equal(hr13.expectedCashInHand, 1610);

  // Automatic hourly snapshot creates AUTO checkpoint while keeping existing MANUAL spot check intact
  const autoRes = upsertAutoHourlySnapshot({
    existingShift: shift,
    dateKey,
    targetHour: 12,
    sales,
    utangPayments,
    adjustments,
    now: new Date(2026, 11, 11, 12, 59, 0),
  });
  assert.equal(autoRes.changed, true);
  assert.equal(autoRes.shift.hourlySnapshots?.length, 2);
  assert.ok(autoRes.shift.hourlySnapshots?.some((s) => s.source === 'MANUAL' && s.variance === -50));
  assert.ok(autoRes.shift.hourlySnapshots?.some((s) => s.source === 'AUTO' && s.expectedCashInHand === 1510));

  // Calling again with unchanged data is a no-op
  const autoRepeat = upsertAutoHourlySnapshot({
    existingShift: autoRes.shift,
    dateKey,
    targetHour: 12,
    sales,
    utangPayments,
    adjustments,
    now: new Date(2026, 11, 11, 12, 59, 30),
  });
  assert.equal(autoRepeat.changed, false);

  // CSV exports produce valid headers & rows
  const txCsv = buildTransactionsCsv(sales);
  assert.ok(txCsv.includes('Receipt No,Status,Payment Type'));
  assert.ok(txCsv.includes('#FGS-2026-0102'));
  const auditCsv = buildHourlyAuditCsv(dateKey, timeline);
  assert.ok(auditCsv.includes('Expected Cash in Hand (PHP)'));
  assert.ok(auditCsv.includes('Cashier: Cashier A'));
});


