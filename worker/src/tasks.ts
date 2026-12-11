// The five scan/analysis jobs. Same prompts and fields as the Express server (server.ts), so the app does not change.
import { parseDataUrl, type Part } from './lib';

export type Task = {
  /** Returns the model input, or an error string for the user (HTTP 400). */
  build: (body: any) => { parts: Part[] } | { error: string };
  schema: any;
  failMessage: string;
  /** Some endpoints reply without the `usage` field. */
  withUsage: boolean;
};

const str = (description?: string) => (description ? { type: 'string', description } : { type: 'string' });
const num = (description?: string) => (description ? { type: 'number', description } : { type: 'number' });

// ---------------------------------------------------------------- scan-card
const CARD_PROMPT = `Analyze this document / card / PDF file.
Extract key information into structured JSON:
- Title / Name of the card or document (e.g., HDFC Regalia Credit Card, Driving License, LIC Insurance Policy, Aadhaar/Passport)
- Category: "credit_card", "debit_card", "id_card", "insurance", "license", "passport", "other"
- Issuer / Bank / Organization name
- Cardholder / Document owner name
- Document / Card number (format nicely or mask sensitive middle digits)
- Expiry Date or Valid Until Date in YYYY-MM-DD format (if only MM/YY is present, assume end of that month in YYYY-MM-DD)
- Issue Date in YYYY-MM-DD format if visible
- Custom key-value pairs for any additional specific details found (e.g. CVV omitted, policy sum assured, vehicle class, etc.)
- Short notes`;

const scanCard: Task = {
  withUsage: true,
  failMessage: 'Failed to scan document',
  build: (body) => {
    const front = parseDataUrl(body?.frontImage);
    if (!body?.frontImage) return { error: 'frontImage base64 data URL is required' };
    if (!front) return { error: 'Invalid frontImage base64 format or unsupported file type' };
    const parts: Part[] = [{ inlineData: front }];
    const back = parseDataUrl(body?.backImage);
    if (back) parts.push({ inlineData: back });
    parts.push({ text: CARD_PROMPT });
    return { parts };
  },
  schema: {
    type: 'object',
    properties: {
      title: str('Card or document name'),
      category: str('One of credit_card, debit_card, id_card, insurance, license, passport, other'),
      issuer: str('Issuer organization or bank'),
      holderName: str('Cardholder or document owner name'),
      documentNumber: str('Identification number'),
      expiryDate: str('Expiry date in YYYY-MM-DD format'),
      issueDate: str('Issue date in YYYY-MM-DD format'),
      customFields: {
        type: 'array',
        items: { type: 'object', properties: { key: str(), value: str() }, required: ['key', 'value'] },
      },
      notes: str('Short summary'),
    },
    required: ['title', 'category', 'expiryDate'],
  },
};

// ---------------------------------------------------------------- scan-vehicle-rc
const RC_PROMPT = `Analyze this Vehicle Registration Certificate (RC) document or image.
Extract key vehicle details into structured JSON:
- vehicleName: Make and model name (e.g., Honda Civic, Hyundai Creta, Toyota Corolla, Royal Enfield Classic 350)
- registrationNumber: Registration number / License plate (e.g., MH-12-AB-1234, KA-01-HH-5678)
- vehicleType: Choose one of "car", "suv", "motorcycle", "scooter", "ev", "truck", "other"
- fuelType: Choose one of "petrol", "diesel", "electric", "hybrid", "cng"
- makeYear: Manufacturing year as a 4-digit number (e.g., 2021)
- odometerReading: Current odometer reading in km if shown (number or 0)
- vehicleLifeDate: Date until which the registration is valid ("Regn. valid upto" / "Validity" / "Valid till") in YYYY-MM-DD format if visible. Do NOT use an insurance date here
- ownerName: Registered owner name
- vinNumber: Chassis number or VIN if visible
- notes: Summary or additional specs found`;

const scanVehicleRc: Task = {
  withUsage: true,
  failMessage: 'Failed to scan vehicle RC',
  build: (body) => {
    if (!body?.documentImage) return { error: 'documentImage base64 data URL is required' };
    const doc = parseDataUrl(body.documentImage);
    if (!doc) return { error: 'Invalid documentImage base64 format or unsupported file type' };
    return { parts: [{ inlineData: doc }, { text: RC_PROMPT }] };
  },
  schema: {
    type: 'object',
    properties: {
      vehicleName: str('Vehicle make and model'),
      registrationNumber: str('Registration number'),
      vehicleType: str('car, suv, motorcycle, scooter, ev, truck, other'),
      fuelType: str('petrol, diesel, electric, hybrid, cng'),
      makeYear: num('Manufacture year'),
      odometerReading: num('Odometer reading'),
      vehicleLifeDate: str('Registration valid upto, YYYY-MM-DD'),
      ownerName: str('Owner name'),
      vinNumber: str('VIN / Chassis number'),
      notes: str('Summary notes'),
    },
    required: ['vehicleName', 'registrationNumber', 'vehicleType', 'fuelType'],
  },
};

// ---------------------------------------------------------------- analyze-nutrition
const NUTRIENTS: Array<[string, string]> = [
  ['calories', 'Estimated total energy in kcal (integer)'],
  ['protein', 'Protein in grams (number rounded to 1 decimal)'],
  ['carbs', 'Total Carbohydrates in grams (number rounded to 1 decimal)'],
  ['fat', 'Total Fat in grams (number rounded to 1 decimal)'],
  ['saturatedFat', 'Saturated Fat in grams (number rounded to 1 decimal)'],
  ['transFat', 'Trans Fat in grams (number rounded to 1 decimal)'],
  ['fiber', 'Dietary Fiber in grams (number rounded to 1 decimal)'],
  ['sugar', 'Total Sugar in grams (number rounded to 1 decimal)'],
  ['cholesterol', 'Cholesterol in mg (number rounded to 0 decimals)'],
  ['vitaminA', 'Vitamin A in mcg (number rounded to 0 decimals)'],
  ['vitaminB1', 'Vitamin B1 / Thiamine in mg (number rounded to 2 decimals)'],
  ['vitaminB2', 'Vitamin B2 / Riboflavin in mg (number rounded to 2 decimals)'],
  ['vitaminB3', 'Vitamin B3 / Niacin in mg (number rounded to 1 decimal)'],
  ['vitaminB5', 'Vitamin B5 / Pantothenic Acid in mg (number rounded to 1 decimal)'],
  ['vitaminB6', 'Vitamin B6 / Pyridoxine in mg (number rounded to 2 decimals)'],
  ['vitaminB7', 'Vitamin B7 / Biotin in mcg (number rounded to 1 decimal)'],
  ['vitaminB9', 'Vitamin B9 / Folate in mcg (number rounded to 0 decimals)'],
  ['vitaminB12', 'Vitamin B12 / Cobalamin in mcg (number rounded to 2 decimals)'],
  ['vitaminC', 'Vitamin C in mg (number rounded to 1 decimal)'],
  ['vitaminD', 'Vitamin D in mcg (number rounded to 1 decimal)'],
  ['vitaminE', 'Vitamin E in mg (number rounded to 1 decimal)'],
  ['vitaminK', 'Vitamin K in mcg (number rounded to 1 decimal)'],
  ['calcium', 'Calcium in mg (number rounded to 0 decimals)'],
  ['iron', 'Iron in mg (number rounded to 1 decimal)'],
  ['magnesium', 'Magnesium in mg (number rounded to 0 decimals)'],
  ['potassium', 'Potassium in mg (number rounded to 0 decimals)'],
  ['sodium', 'Sodium in mg (number rounded to 0 decimals)'],
  ['zinc', 'Zinc in mg (number rounded to 1 decimal)'],
  ['phosphorus', 'Phosphorus in mg (number rounded to 0 decimals)'],
  ['copper', 'Copper in mg (number rounded to 2 decimals)'],
  ['manganese', 'Manganese in mg (number rounded to 2 decimals)'],
  ['selenium', 'Selenium in mcg (number rounded to 1 decimal)'],
];

const nutritionPrompt = (description: string) => `You are a certified clinical nutritionist and dietitian expert in global and Indian regional cuisine.
Analyze the following user-provided meal description and calculate its complete nutritional profile including all macronutrients, vitamins, and essential minerals/trace elements.

Meal Description: "${description}"

Based on standard nutritional databases (USDA FoodData Central, ICMR-NIN Food Composition Tables for Indian Foods), estimate realistic nutrient values for the quantities/items described or implied in the meal description.

Provide a structured JSON response with:
- mealTitle: Short, clean title summarizing the meal (e.g. "Roti with Dal Tadka & Paneer Butter Masala")
${NUTRIENTS.map(([k, d]) => `- ${k}: ${d}`).join('\n')}
- summary: A concise 1-2 sentence nutritional insight or health summary regarding this meal.`;

const analyzeNutrition: Task = {
  withUsage: true,
  failMessage: 'Failed to analyze nutrition',
  build: (body) => {
    const description = body?.description;
    if (!description || typeof description !== 'string') return { error: 'Meal description is required' };
    return { parts: [{ text: nutritionPrompt(description.slice(0, 2000)) }] };
  },
  schema: {
    type: 'object',
    properties: {
      mealTitle: str(),
      ...Object.fromEntries(NUTRIENTS.map(([k]) => [k, k === 'calories' ? { type: 'integer' } : num()])),
      summary: str(),
    },
    required: ['mealTitle', 'calories', 'protein', 'carbs', 'fat', 'summary'],
  },
};

// ---------------------------------------------------------------- scan-inventory
const INVENTORY_PROMPT = `Analyze this product label, tag, box, or packaging image/PDF.
Extract key product details into structured JSON:
- title: Product Name / Title
- productType: Product type (e.g., Laptop, Smart TV, Air Purifier, Power Drill, Microwave)
- brand: Brand name (e.g., Sony, Samsung, Dell, Bosch, Philips)
- model: Model number / identifier
- size: Size / dimensions / capacity (if visible)
- grade: Grade / quality / version (if visible)
- color: Color of the product
- category: Category (e.g., Electronics, Appliances, Furniture, Tools, IT Equipment, Hardware, Other)
- otherFeatures: Summary of other notable features listed on the label
- notes: Additional notes or description`;

const scanInventory: Task = {
  withUsage: true,
  failMessage: 'Failed to scan inventory label',
  build: (body) => {
    if (!body?.image) return { error: 'image base64 data URL is required' };
    const img = parseDataUrl(body.image);
    if (!img) return { error: 'Invalid image base64 format or unsupported file type' };
    return { parts: [{ inlineData: img }, { text: INVENTORY_PROMPT }] };
  },
  schema: {
    type: 'object',
    properties: {
      title: str(),
      productType: str(),
      brand: str(),
      model: str(),
      size: str(),
      grade: str(),
      color: str(),
      category: str(),
      otherFeatures: str(),
      notes: str(),
    },
    required: ['title', 'brand', 'category'],
  },
};

// ---------------------------------------------------------------- estimate-calories
const estimateCalories: Task = {
  withUsage: false,
  failMessage: 'Failed to estimate calories',
  build: (body) => {
    const what = String(body?.description || body?.mealName || 'Balanced Meal').slice(0, 2000);
    return {
      parts: [{ text: `Estimate total calories in kcal for meal: "${what}". Return JSON with {"calories": number, "breakdown": string}.` }],
    };
  },
  schema: {
    type: 'object',
    properties: { calories: { type: 'integer' }, breakdown: str() },
    required: ['calories', 'breakdown'],
  },
};

export const TASKS: Record<string, Task> = {
  '/api/scan-card': scanCard,
  '/api/scan-vehicle-rc': scanVehicleRc,
  '/api/analyze-nutrition': analyzeNutrition,
  '/api/scan-inventory': scanInventory,
  '/api/estimate-calories': estimateCalories,
};
