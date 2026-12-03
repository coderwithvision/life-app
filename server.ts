import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { Type } from '@google/genai';
import { getAiClient, AiConfigError, AI_PROVIDER } from './aiProvider';
import dotenv from 'dotenv';
import firebaseConfig from './firebase-applet-config.json';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';

// ---------------------------------------------------------------------------
// Security for the public API (needed once the Android/iOS apps call this server)
// ---------------------------------------------------------------------------

// Origins used by the Capacitor WebViews (+ anything extra in ALLOWED_ORIGINS, comma separated).
const allowedOrigins = new Set<string>([
  'capacitor://localhost', // iOS app
  'https://localhost',     // Android app (Capacitor default scheme)
  'http://localhost',
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean),
]);

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Verify the caller's Firebase ID token via Google's Identity Toolkit (no extra dependency).
const tokenCache = new Map<string, { uid: string; expires: number }>();
async function verifyIdToken(idToken: string): Promise<string | null> {
  const cached = tokenCache.get(idToken);
  if (cached && cached.expires > Date.now()) return cached.uid;

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) }
  );
  if (!response.ok) return null;
  const data: any = await response.json();
  const uid: string | undefined = data?.users?.[0]?.localId;
  if (!uid) return null;

  if (tokenCache.size > 5000) tokenCache.clear();
  tokenCache.set(idToken, { uid, expires: Date.now() + 5 * 60 * 1000 });
  return uid;
}

// Simple per-user limit so one account cannot burn through the Gemini quota.
const RATE_LIMIT_PER_MINUTE = Number(process.env.RATE_LIMIT_PER_MINUTE) || 20;
const hits = new Map<string, number[]>();
function isRateLimited(uid: string): boolean {
  const now = Date.now();
  const recent = (hits.get(uid) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(uid, recent);
  return recent.length > RATE_LIMIT_PER_MINUTE;
}

app.get('/healthz', (_req, res) => res.status(200).send('ok'));
console.log(`AI provider: ${AI_PROVIDER}`);

app.use('/api', async (req, res, next) => {
  if (req.method === 'OPTIONS') return next();
  const match = (req.headers.authorization || '').match(/^Bearer (.+)$/);
  if (!match) return res.status(401).json({ error: 'Please sign in to use this feature.' });
  let uid: string | null = null;
  try {
    uid = await verifyIdToken(match[1]);
  } catch (err) {
    console.error('Token verification failed:', err);
    return res.status(503).json({ error: 'Could not verify your session. Please try again.' });
  }
  if (!uid) return res.status(401).json({ error: 'Your session expired. Please sign in again.' });
  if (isRateLimited(uid)) return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
  next();
});

app.use(express.json({ limit: '15mb' }));

// API Endpoint: Card/Document Scan Endpoint using the configured AI provider
app.post('/api/scan-card', async (req, res) => {
  try {
    const { frontImage, backImage } = req.body;
    if (!frontImage) {
      return res.status(400).json({ error: 'frontImage base64 data URL is required' });
    }

    const ai = getAiClient();
    const parts: any[] = [];

    // Parse base64 data URL for front image or PDF
    const frontMatches = frontImage.match(/^data:(image\/[a-zA-Z+]+|application\/pdf);base64,(.+)$/);
    if (frontMatches) {
      parts.push({
        inlineData: {
          mimeType: frontMatches[1],
          data: frontMatches[2]
        }
      });
    } else {
      return res.status(400).json({ error: 'Invalid frontImage base64 format or unsupported file type' });
    }

    if (backImage) {
      const backMatches = backImage.match(/^data:(image\/[a-zA-Z+]+|application\/pdf);base64,(.+)$/);
      if (backMatches) {
        parts.push({
          inlineData: {
            mimeType: backMatches[1],
            data: backMatches[2]
          }
        });
      }
    }

    parts.push({
      text: `Analyze this document / card / PDF file.
Extract key information into structured JSON:
- Title / Name of the card or document (e.g., HDFC Regalia Credit Card, Driving License, LIC Insurance Policy, Aadhaar/Passport)
- Category: "credit_card", "debit_card", "id_card", "insurance", "license", "passport", "other"
- Issuer / Bank / Organization name
- Cardholder / Document owner name
- Document / Card number (format nicely or mask sensitive middle digits)
- Expiry Date or Valid Until Date in YYYY-MM-DD format (if only MM/YY is present, assume end of that month in YYYY-MM-DD)
- Issue Date in YYYY-MM-DD format if visible
- Custom key-value pairs for any additional specific details found (e.g. CVV omitted, policy sum assured, vehicle class, etc.)
- Short notes`
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING, description: 'Card or document name' },
            category: { type: Type.STRING, description: 'One of credit_card, debit_card, id_card, insurance, license, passport, other' },
            issuer: { type: Type.STRING, description: 'Issuer organization or bank' },
            holderName: { type: Type.STRING, description: 'Cardholder or document owner name' },
            documentNumber: { type: Type.STRING, description: 'Identification number' },
            expiryDate: { type: Type.STRING, description: 'Expiry date in YYYY-MM-DD format' },
            issueDate: { type: Type.STRING, description: 'Issue date in YYYY-MM-DD format' },
            customFields: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  key: { type: Type.STRING },
                  value: { type: Type.STRING }
                },
                required: ['key', 'value']
              }
            },
            notes: { type: Type.STRING, description: 'Short summary' }
          },
          required: ['title', 'category', 'expiryDate']
        }
      }
    });

    const text = response.text || '{}';
    const parsed = JSON.parse(text);
    return res.json({ success: true, data: parsed, usage: response.usageMetadata });
  } catch (error: any) {
    console.error('Scan card error:', error);
    return res.status(error instanceof AiConfigError ? 422 : 500).json({ error: error?.message || 'Failed to scan document' });
  }
});

// API Endpoint: Scan Vehicle Registration Certificate (RC) using the configured AI provider
app.post('/api/scan-vehicle-rc', async (req, res) => {
  try {
    const { documentImage } = req.body;
    if (!documentImage) {
      return res.status(400).json({ error: 'documentImage base64 data URL is required' });
    }

    const ai = getAiClient();
    const parts: any[] = [];

    const matches = documentImage.match(/^data:(image\/[a-zA-Z+]+|application\/pdf);base64,(.+)$/);
    if (matches) {
      parts.push({
        inlineData: {
          mimeType: matches[1],
          data: matches[2]
        }
      });
    } else {
      return res.status(400).json({ error: 'Invalid documentImage base64 format or unsupported file type' });
    }

    parts.push({
      text: `Analyze this Vehicle Registration Certificate (RC) document or image.
Extract key vehicle details into structured JSON:
- vehicleName: Make and model name (e.g., Honda Civic, Hyundai Creta, Toyota Corolla, Royal Enfield Classic 350)
- registrationNumber: Registration number / License plate (e.g., MH-12-AB-1234, KA-01-HH-5678)
- vehicleType: Choose one of "car", "suv", "motorcycle", "scooter", "ev", "truck", "other"
- fuelType: Choose one of "petrol", "diesel", "electric", "hybrid", "cng"
- makeYear: Manufacturing year as a 4-digit number (e.g., 2021)
- odometerReading: Current odometer reading in km if shown (number or 0)
- insuranceExpiryDate: Insurance expiry date in YYYY-MM-DD format if visible
- ownerName: Registered owner name
- vinNumber: Chassis number or VIN if visible
- notes: Summary or additional specs found`
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vehicleName: { type: Type.STRING, description: 'Vehicle make and model' },
            registrationNumber: { type: Type.STRING, description: 'Registration number' },
            vehicleType: { type: Type.STRING, description: 'car, suv, motorcycle, scooter, ev, truck, other' },
            fuelType: { type: Type.STRING, description: 'petrol, diesel, electric, hybrid, cng' },
            makeYear: { type: Type.NUMBER, description: 'Manufacture year' },
            odometerReading: { type: Type.NUMBER, description: 'Odometer reading' },
            insuranceExpiryDate: { type: Type.STRING, description: 'Insurance expiry YYYY-MM-DD' },
            ownerName: { type: Type.STRING, description: 'Owner name' },
            vinNumber: { type: Type.STRING, description: 'VIN / Chassis number' },
            notes: { type: Type.STRING, description: 'Summary notes' }
          },
          required: ['vehicleName', 'registrationNumber', 'vehicleType', 'fuelType']
        }
      }
    });

    const text = response.text || '{}';
    const parsed = JSON.parse(text);
    return res.json({ success: true, data: parsed, usage: response.usageMetadata });
  } catch (error: any) {
    console.error('Scan vehicle RC error:', error);
    return res.status(error instanceof AiConfigError ? 422 : 500).json({ error: error?.message || 'Failed to scan vehicle RC' });
  }
});

// API Endpoint: Analyze Nutrition using Gemini Flash based solely on meal description
app.post('/api/analyze-nutrition', async (req, res) => {
  try {
    const { description } = req.body;
    if (!description || typeof description !== 'string') {
      return res.status(400).json({ error: 'Meal description is required' });
    }

    const ai = getAiClient();

    const prompt = `You are a certified clinical nutritionist and dietitian expert in global and Indian regional cuisine.
Analyze the following user-provided meal description and calculate its complete nutritional profile including all macronutrients, vitamins, and essential minerals/trace elements.

Meal Description: "${description}"

Based on standard nutritional databases (USDA FoodData Central, ICMR-NIN Food Composition Tables for Indian Foods), estimate realistic nutrient values for the quantities/items described or implied in the meal description.

Provide a structured JSON response with:
- mealTitle: Short, clean title summarizing the meal (e.g. "Roti with Dal Tadka & Paneer Butter Masala")
- calories: Estimated total energy in kcal (integer)
- protein: Protein in grams (number rounded to 1 decimal)
- carbs: Total Carbohydrates in grams (number rounded to 1 decimal)
- fat: Total Fat in grams (number rounded to 1 decimal)
- saturatedFat: Saturated Fat in grams (number rounded to 1 decimal)
- transFat: Trans Fat in grams (number rounded to 1 decimal)
- fiber: Dietary Fiber in grams (number rounded to 1 decimal)
- sugar: Total Sugar in grams (number rounded to 1 decimal)
- cholesterol: Cholesterol in mg (number rounded to 0 decimals)
- vitaminA: Vitamin A in mcg (number rounded to 0 decimals)
- vitaminB1: Vitamin B1 / Thiamine in mg (number rounded to 2 decimals)
- vitaminB2: Vitamin B2 / Riboflavin in mg (number rounded to 2 decimals)
- vitaminB3: Vitamin B3 / Niacin in mg (number rounded to 1 decimal)
- vitaminB5: Vitamin B5 / Pantothenic Acid in mg (number rounded to 1 decimal)
- vitaminB6: Vitamin B6 / Pyridoxine in mg (number rounded to 2 decimals)
- vitaminB7: Vitamin B7 / Biotin in mcg (number rounded to 1 decimal)
- vitaminB9: Vitamin B9 / Folate in mcg (number rounded to 0 decimals)
- vitaminB12: Vitamin B12 / Cobalamin in mcg (number rounded to 2 decimals)
- vitaminC: Vitamin C in mg (number rounded to 1 decimal)
- vitaminD: Vitamin D in mcg (number rounded to 1 decimal)
- vitaminE: Vitamin E in mg (number rounded to 1 decimal)
- vitaminK: Vitamin K in mcg (number rounded to 1 decimal)
- calcium: Calcium in mg (number rounded to 0 decimals)
- iron: Iron in mg (number rounded to 1 decimal)
- magnesium: Magnesium in mg (number rounded to 0 decimals)
- potassium: Potassium in mg (number rounded to 0 decimals)
- sodium: Sodium in mg (number rounded to 0 decimals)
- zinc: Zinc in mg (number rounded to 1 decimal)
- phosphorus: Phosphorus in mg (number rounded to 0 decimals)
- copper: Copper in mg (number rounded to 2 decimals)
- manganese: Manganese in mg (number rounded to 2 decimals)
- selenium: Selenium in mcg (number rounded to 1 decimal)
- summary: A concise 1-2 sentence nutritional insight or health summary regarding this meal.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mealTitle: { type: Type.STRING },
            calories: { type: Type.INTEGER },
            protein: { type: Type.NUMBER },
            carbs: { type: Type.NUMBER },
            fat: { type: Type.NUMBER },
            saturatedFat: { type: Type.NUMBER },
            transFat: { type: Type.NUMBER },
            fiber: { type: Type.NUMBER },
            sugar: { type: Type.NUMBER },
            cholesterol: { type: Type.NUMBER },
            vitaminA: { type: Type.NUMBER },
            vitaminB1: { type: Type.NUMBER },
            vitaminB2: { type: Type.NUMBER },
            vitaminB3: { type: Type.NUMBER },
            vitaminB5: { type: Type.NUMBER },
            vitaminB6: { type: Type.NUMBER },
            vitaminB7: { type: Type.NUMBER },
            vitaminB9: { type: Type.NUMBER },
            vitaminB12: { type: Type.NUMBER },
            vitaminC: { type: Type.NUMBER },
            vitaminD: { type: Type.NUMBER },
            vitaminE: { type: Type.NUMBER },
            vitaminK: { type: Type.NUMBER },
            calcium: { type: Type.NUMBER },
            iron: { type: Type.NUMBER },
            magnesium: { type: Type.NUMBER },
            potassium: { type: Type.NUMBER },
            sodium: { type: Type.NUMBER },
            zinc: { type: Type.NUMBER },
            phosphorus: { type: Type.NUMBER },
            copper: { type: Type.NUMBER },
            manganese: { type: Type.NUMBER },
            selenium: { type: Type.NUMBER },
            summary: { type: Type.STRING }
          },
          required: ['mealTitle', 'calories', 'protein', 'carbs', 'fat', 'summary']
        }
      }
    });

    const text = response.text || '{}';
    const parsed = JSON.parse(text);
    return res.json({ success: true, data: parsed, usage: response.usageMetadata });
  } catch (error: any) {
    console.error('Analyze nutrition error:', error);
    return res.status(error instanceof AiConfigError ? 422 : 500).json({ error: error?.message || 'Failed to analyze nutrition' });
  }
});

// API Endpoint: Scan Inventory Label / Tag using Gemini Flash
app.post('/api/scan-inventory', async (req, res) => {
  try {
    const { image } = req.body;
    if (!image) {
      return res.status(400).json({ error: 'image base64 data URL is required' });
    }

    const ai = getAiClient();
    const parts: any[] = [];

    const matches = image.match(/^data:(image\/[a-zA-Z+]+|application\/pdf);base64,(.+)$/);
    if (matches) {
      parts.push({
        inlineData: {
          mimeType: matches[1],
          data: matches[2]
        }
      });
    } else {
      return res.status(400).json({ error: 'Invalid image base64 format or unsupported file type' });
    }

    parts.push({
      text: `Analyze this product label, tag, box, or packaging image/PDF.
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
- notes: Additional notes or description`
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            productType: { type: Type.STRING },
            brand: { type: Type.STRING },
            model: { type: Type.STRING },
            size: { type: Type.STRING },
            grade: { type: Type.STRING },
            color: { type: Type.STRING },
            category: { type: Type.STRING },
            otherFeatures: { type: Type.STRING },
            notes: { type: Type.STRING }
          },
          required: ['title', 'brand', 'category']
        }
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({ success: true, data: parsed, usage: response.usageMetadata });
  } catch (error: any) {
    console.error('Scan inventory error:', error);
    return res.status(error instanceof AiConfigError ? 422 : 500).json({ error: error?.message || 'Failed to scan inventory label' });
  }
});

// Legacy/Compatibility endpoint for estimate calories
app.post('/api/estimate-calories', async (req, res) => {
  try {
    const { mealName, description } = req.body;
    const descToUse = description || mealName || 'Balanced Meal';
    const ai = getAiClient();

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Estimate total calories in kcal for meal: "${descToUse}". Return JSON with {"calories": number, "breakdown": string}.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            calories: { type: Type.INTEGER },
            breakdown: { type: Type.STRING }
          },
          required: ['calories', 'breakdown']
        }
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({ success: true, data: parsed });
  } catch (error: any) {
    return res.status(error instanceof AiConfigError ? 422 : 500).json({ error: error?.message || 'Failed to estimate calories' });
  }
});

// Vite middleware for development / static server for production
async function startServer() {
  const httpServer = http.createServer(app);
  if (process.env.NODE_ENV !== 'production') {
    // Live reload: pages refresh themselves when a file changes. The reload channel shares the server's own
    // port, so it also works from a phone on the same Wi-Fi. Set DISABLE_HMR=true to switch it off.
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
