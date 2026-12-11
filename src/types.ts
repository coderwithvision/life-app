export enum TaskType {
  ONE_TIME = 'one-time',
  RECURRING = 'recurring'
}

export enum RecurrenceType {
  STRICT = 'strict',
  COMPLETION = 'completion'
}

export enum TaskPriority {
  NEGLIGIBLE = '-2',
  LOW = '-1',
  MEDIUM = '0',
  HIGH = '1',
  URGENT = '2'
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  icon?: string;
  userId?: string; // Optional for shared/global tags
}

export type TaskSubTab = 'all' | 'one-time' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly' | 'custom' | 'count' | 'goals' | 'projects';

export interface Goal {
  id: string;
  title: string;
  description?: string;
  tags: string[];
  createdAt: any;
  userId: string;
  order?: number;
}

export interface Project {
  id: string;
  title: string;
  description?: string;
  goalId?: string;
  tags: string[];
  createdAt: any;
  userId: string;
  order?: number;
}

export interface Routine {
  id: string;
  title: string;
  description?: string;
  tags: string[];
  createdAt: any;
  userId: string;
  order?: number;
  startTime?: string;
  endTime?: string;
}

export type TrackingType = 'tick' | 'batch log' | 'time log';

export interface RecurrenceConfig {
  type: 'none' | 'interval' | 'weekly' | 'monthly-relative' | 'end-of-month';
  interval?: number;
  unit?: 'days' | 'weeks' | 'months' | 'years';
  weekDays?: string[];
  dayInstance?: '1st' | '2nd' | '3rd' | '4th' | 'last';
  dayOfWeek?: string;
}

export interface TimestampedNote {
  id: string;
  content: string;
  createdAt: string; // ISO String timestamp
}

export interface Task {
  id: string;
  title: string;
  type: TaskType;
  priority: TaskPriority;
  frequency?: string;
  recurrenceType?: RecurrenceType;
  recurrence?: RecurrenceConfig;
  tags: string[];
  projectId?: string | null;
  goalId?: string | null;
  routineId?: string | null;
  targetTime?: string;
  targetTimeMinutes?: number;
  routineOrder?: number;
  completedAt?: any;
  duration: number; // minutes
  dueDate?: any;
  initialDueDate?: any;
  status: 'pending' | 'completed';
  userId: string;
  createdAt: any;
  count?: number;
  history?: Record<string, number>;
  trackingType?: TrackingType;
  deleted?: boolean;
  notes?: string;
  timestampedNotes?: TimestampedNote[];
  customOrder?: number;
}

export interface ListItem {
  id: string;
  content: string;
  completed: boolean;
  order: number;
}

export interface UserList {
  id: string;
  title: string;
  userId: string;
  createdAt: any;
  items: ListItem[];
}

export interface Transaction {
  id: string;
  title: string;
  type: 'income' | 'expense';
  amount: number;
  tags: string[];
  date: any;
  note?: string;
  userId: string;
  projectId?: string | null;
  goalId?: string | null;
  /** Set when this expense mirrors a vehicle entry (tyre, parking, accessory): both sides stay in step. */
  vehicleId?: string;
  vehicleRecordId?: string;
}

export type AppFeature = 'tasks' | 'finance' | 'lists' | 'renewals' | 'calories' | 'vehicle' | 'inventory' | 'battery' | 'routines' | 'credit';

export type TaskManagementSubTab = 'tasks' | 'growth' | 'vault';

export type RenewalCategory = 'credit_card' | 'debit_card' | 'id_card' | 'insurance' | 'license' | 'passport' | 'other' | (string & {});

export interface RenewalCustomField {
  key: string;
  value: string;
}

export interface RenewalHistoryInstance {
  id: string; // unique timestamp/id
  renewalDate: string; // date this renewal was executed (YYYY-MM-DD)
  previousExpiryDate: string; // the expiry date prior to this renewal
  newExpiryDate: string; // the newly assigned expiry date
  previousIssueDate?: string;
  newIssueDate?: string;
  previousDocumentNumber?: string;
  newDocumentNumber?: string;
  frontImageUrl?: string; // renewed document front image
  backImageUrl?: string; // renewed document back image
  previousFrontImageUrl?: string; // previous archived front image
  previousBackImageUrl?: string; // previous archived back image
  pdfUrl?: string; // renewed document PDF data URL
  pdfFileName?: string; // original filename of renewed PDF
  previousPdfUrl?: string; // previous archived PDF data URL
  previousPdfFileName?: string; // previous archived PDF filename
  uploadType?: 'images' | 'pdf'; // whether images or pdf was uploaded
  previousUploadType?: 'images' | 'pdf';
  renewalCost?: number; // fee or premium amount paid
  renewalNotes?: string; // notes/remarks for this renewal execution
  archivedAt: string; // ISO timestamp
  imagesPurgedAt?: string; // set when the archived images/PDF were auto-deleted (see utils/archiveRetention.ts)
}

export interface Renewal {
  id: string;
  title: string;
  category: RenewalCategory;
  issuer?: string;
  holderName?: string;
  documentNumber?: string;
  expiryDate: string; // YYYY-MM-DD
  issueDate?: string; // YYYY-MM-DD
  customFields?: RenewalCustomField[];
  frontImageUrl?: string;
  backImageUrl?: string;
  pdfUrl?: string; // active document PDF data URL
  pdfFileName?: string; // active document PDF filename
  uploadType?: 'images' | 'pdf'; // whether active document is images or pdf
  notes?: string;
  userId: string;
  createdAt: any;
  /** Set on insurance / PUC / roadside renewals that belong to a vehicle (cannot be deleted on their own). */
  vehicleId?: string;
  vehicleKind?: 'insurance' | 'pollution' | 'roadside';
  renewalHistory?: RenewalHistoryInstance[];
  lastRenewedAt?: string;
  renewalCount?: number;
}

export interface Ingredient {
  name: string;
  quantity?: number;
  unit?: string;
}

export interface Meal {
  id: string;
  mealName: string;
  description?: string;
  calories: number;
  // Macros
  protein?: number; // g
  carbs?: number; // g
  fat?: number; // g
  saturatedFat?: number; // g
  transFat?: number; // g
  fiber?: number; // g
  sugar?: number; // g
  cholesterol?: number; // mg
  // Vitamins
  vitaminA?: number; // mcg
  vitaminB1?: number; // mg
  vitaminB2?: number; // mg
  vitaminB3?: number; // mg
  vitaminB5?: number; // mg
  vitaminB6?: number; // mg
  vitaminB7?: number; // mcg
  vitaminB9?: number; // mcg (Folate)
  vitaminB12?: number; // mcg
  vitaminC?: number; // mg
  vitaminD?: number; // mcg
  vitaminE?: number; // mg
  vitaminK?: number; // mcg
  // Minerals & Micro
  calcium?: number; // mg
  iron?: number; // mg
  magnesium?: number; // mg
  potassium?: number; // mg
  sodium?: number; // mg
  zinc?: number; // mg
  phosphorus?: number; // mg
  copper?: number; // mg
  manganese?: number; // mg
  selenium?: number; // mcg
  calorieBreakdown?: string;
  dateTime: any;
  notes?: string;
  userId: string;
  createdAt: any;
}

export interface UserSettings {
  currency: string;
  currencySymbol: string;
  enabledFeatures?: AppFeature[];
  hasConfiguredFeatures?: boolean;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  }
}

export interface InventoryUser {
  id: string;
  name: string;
  role: string;
  email?: string;
  department?: string;
  userId: string;
  createdAt: any;
}

export interface InventoryItem {
  id: string;
  title: string;
  productType: string;
  brand: string;
  model: string;
  size?: string;
  grade?: string;
  color?: string;
  category: string;
  assignedUserId?: string;
  dateOfPurchase: string; // YYYY-MM-DD
  dateOfCommissioning?: string; // YYYY-MM-DD
  dateOfDecommissioning?: string; // YYYY-MM-DD
  status: 'purchased' | 'commissioned' | 'decommissioned';
  otherFeatures?: string;
  imageUrl?: string;
  notes?: string;
  userId: string;
  createdAt: any;
}

export interface BatteryDevice {
  id: string;
  deviceName: string;
  location: string;
  batteryType: string;
  batteryCount: number;
  notes?: string;
  userId: string;
  createdAt: any;
}

export interface BatteryReplacement {
  id: string;
  deviceId: string;
  replacementDate: string; // YYYY-MM-DD
  batteryBrand: string;
  batteryModel: string;
  condition?: 'new' | 'partially_used';
  notes?: string;
  userId: string;
  createdAt: any;
}

export interface Vehicle {
  id: string;
  vehicleName: string;
  registrationNumber: string;
  vehicleType: 'car' | 'suv' | 'motorcycle' | 'scooter' | 'ev' | 'truck' | 'other';
  fuelType: 'petrol' | 'diesel' | 'electric' | 'hybrid' | 'cng';
  makeYear?: number;
  odometerReading?: number; // in km or miles
  insuranceExpiryDate?: string; // legacy: used to hold the "Vehicle Life" date; read through vehicleLife() in utils/vehicleStats
  vehicleLifeDate?: string; // YYYY-MM-DD: registration validity as printed on the RC
  tankCapacityL?: number; // optional; lets the app tell how much fuel is left
  serviceEveryKm?: number; // optional override of the default service interval
  serviceEveryMonths?: number;
  ownerName?: string;
  vinNumber?: string;
  notes?: string;
  rcDocumentUrl?: string; // stored image/pdf base64 or URL
  userId: string;
  createdAt: any;
}

export interface VehicleServiceLog {
  id: string;
  vehicleId: string;
  odometerReading: number;
  price: number;
  remarks: string;
  logTimestamp: string;
  location?: string;
  userId: string;
  createdAt: any;
}

export interface VehicleBodyShopLog {
  id: string;
  vehicleId: string;
  odometerReading: number;
  price: number;
  remarks: string;
  logTimestamp: string;
  location?: string;
  userId: string;
  createdAt: any;
}

export interface VehicleFuelLog {
  id: string;
  vehicleId: string;
  vehicleName?: string;
  entryNo?: string;
  odometerReading: number;
  density?: number;
  pricePerLiter: number;
  quantity: number;
  liters?: number;
  totalAmount: number;
  totalCost?: number;
  distanceKm?: number;
  calcAvgKml?: number;
  cumulativeDistanceKm?: number;
  cumulativeQuantityL?: number;
  cumulativeAverageKml?: number;
  cumulativeExpenditureInr?: number;
  runningCostPerKm?: number;
  fuelLeftInTank?: number;
  mileageLeft?: number;
  logTimestamp: string;
  refuelDate?: string;
  location?: string;
  station?: string;
  fullTank?: boolean;
  notes?: string;
  userId: string;
  createdAt: any;
}

export interface VehicleTyrePressureLog {
  id: string;
  vehicleId: string;
  tyrePressurePsi: number;
  pricePaid: number;
  logTimestamp: string;
  userId: string;
  createdAt: any;
}

export interface VehiclePollutionLog {
  id: string;
  vehicleId: string;
  testDate: string;
  expiryDate: string;
  certificateNumber?: string;
  testingStation?: string;
  cost?: number;
  notes?: string;
  userId: string;
  createdAt: any;
}

export interface VehicleAccessoryLog {
  id: string;
  vehicleId: string;
  description: string;
  price: number;
  source: string;
  purchaseDate: string;
  userId: string;
  createdAt: any;
}

export interface VehicleParkingLog {
  id: string;
  vehicleId: string;
  location: string;
  pricePaid: number;
  logTimestamp: string;
  userId: string;
  createdAt: any;
}

export interface VehicleInsuranceRenewalLog {
  id: string;
  vehicleId: string;
  renewalDate: string;
  validUptoDate: string;
  insuranceCompany: string;
  price: number;
  remarks: string;
  userId: string;
  createdAt: any;
}

export interface VehicleRoadsideAssistanceLog {
  id: string;
  vehicleId: string;
  provider: string;
  planName: string;
  startDate: string;
  expiryDate: string;
  cost: number;
  contactNumber?: string;
  notes?: string;
  userId: string;
  createdAt: any;
}


/** One entry in the single vehicle log collection (replaces the six separate log collections). */
export type VehicleRecordKind = 'fuel' | 'service' | 'bodyshop' | 'tyre' | 'parking' | 'accessory';

export interface VehicleRecord {
  id: string;
  userId: string;
  vehicleId: string;
  kind: VehicleRecordKind;
  /** When it happened, always an ISO timestamp (UTC). */
  at: string;
  /** Money paid: fuel total, service bill, parking fee, ... */
  amount: number;
  odometer?: number;
  // fuel
  quantity?: number; // litres
  pricePerLiter?: number;
  density?: number;
  fullTank?: boolean; // false only when the tank was not filled up
  kmlStored?: number; // mileage the old sheet had worked out; only used when it cannot be calculated
  // service / body shop
  remarks?: string;
  // tyre
  psi?: number;
  // parking
  days?: number;
  hours?: number;
  // accessory
  description?: string;
  source?: string;
  /** GPS position taken in the background (never asked for). */
  place?: string;
  /** Linked expense in Expenses (tyre, parking, accessory). */
  txId?: string;
  importKey?: string;
  createdAt?: any;
}
