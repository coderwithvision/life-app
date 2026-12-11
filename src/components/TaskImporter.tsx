import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Upload, FileText, Check, AlertCircle, RefreshCw, 
  Table, Settings, CheckSquare, Sparkles, HelpCircle, 
  Plus, Trash2, ArrowRight, Play, ChevronRight, X
} from 'lucide-react';
import { auth, db } from '../firebase';
import { collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import { addDoc } from '../services/firestoreMeter';
import { taskService, routineService, metaService } from '../services/dataService';
import CategoryImporter from './CategoryImporter';
import { Task, TaskType, RecurrenceType, TaskPriority, Tag, Routine } from '../types';

interface ParsedTaskRow {
  index: number;
  rawCells: string[];
  title: string;
  routineName: string;
  frequencyRaw: string;
  durationRaw: string;
  priorityRaw: string;
  sphereRaw: string;
  tagsRaw: string;
  dueDateRaw: string;
  
  // Parsed metadata
  isValid: boolean;
  selected: boolean;
  parsedPriority: TaskPriority;
  parsedDuration: number; // minutes
  parsedTags: string[];
  parsedDueDate: Date | null;
  parsedRecurrenceType: RecurrenceType;
  parsedRecurrenceConfig: any;
}

const PRIORITY_BADGES: Record<TaskPriority, { label: string; bg: string; text: string; border: string }> = {
  [TaskPriority.NEGLIGIBLE]: { label: 'Negligible', bg: 'bg-cyan-50/70', text: 'text-cyan-600', border: 'border-cyan-100' },
  [TaskPriority.LOW]: { label: 'Low', bg: 'bg-emerald-50/70', text: 'text-emerald-600', border: 'border-emerald-100' },
  [TaskPriority.MEDIUM]: { label: 'Medium', bg: 'bg-yellow-50/70', text: 'text-yellow-600', border: 'border-yellow-105' },
  [TaskPriority.HIGH]: { label: 'High', bg: 'bg-orange-50/70', text: 'text-orange-600', border: 'border-orange-100' },
  [TaskPriority.URGENT]: { label: 'Urgent', bg: 'bg-rose-50/70', text: 'text-rose-600', border: 'border-rose-100' },
};

const DEFAULT_TAG_SPECS: Record<string, { color: string; icon: string }> = {
  finance: { color: '#059669', icon: 'Wallet' },
  parents: { color: '#fbbf24', icon: 'Users' },
  self: { color: '#8b5cf6', icon: 'User' },
  personal: { color: '#8b5cf6', icon: 'User' },
  career: { color: '#2563eb', icon: 'Briefcase' },
  investive: { color: '#eab308', icon: 'TrendingUp' },
  essential: { color: '#0ea5e9', icon: 'Sparkles' },
  essentials: { color: '#0ea5e9', icon: 'Sparkles' },
  entropy: { color: '#64748b', icon: 'Flame' },
  home: { color: '#f59e0b', icon: 'Home' },
  family: { color: '#f59e0b', icon: 'Users' },
  health: { color: '#f43f5e', icon: 'Heart' },
  spouse: { color: '#ef4444', icon: 'User' },
  official: { color: '#4f46e5', icon: 'Laptop' },
  'social media': { color: '#ec4899', icon: 'GlassWater' },
};

export default function TaskImporter({
  tags,
  routines,
  onClose,
  onImportComplete
}: {
  tags: Tag[];
  routines: Routine[];
  onClose: () => void;
  onImportComplete: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [showCategoryImport, setShowCategoryImport] = useState(false);
  const [inputText, setInputText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Parsed columns & mapping
  const [delimiter, setDelimiter] = useState<string>('\t');
  const [hasHeaders, setHasHeaders] = useState<boolean>(true);
  const [columnNames, setColumnNames] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<ParsedTaskRow[]>([]);
  
  // Mapping state: column index -> property key
  const [mappings, setMappings] = useState<Record<string, number>>({
    title: 0,
    routineName: -1,
    frequencyRaw: -1,
    durationRaw: -1,
    priorityRaw: -1,
    sphereRaw: -1,
    tagsRaw: -1,
    dueDateRaw: -1
  });

  // Import stats
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importLogs, setImportLogs] = useState<string[]>([]);
  const [importSummary, setImportSummary] = useState<{
    tasks: number;
    tags: number;
    routines: number;
  }>({ tasks: 0, tags: 0, routines: 0 });

  // Parsing Helpers
  const parsePriority = (text: string): TaskPriority => {
    const norm = text.toLowerCase().trim();
    if (norm.includes('top') || norm.includes('urgent') || norm === '2' || norm === '3') {
      return TaskPriority.URGENT;
    }
    if (norm.includes('high') || norm === '1') {
      return TaskPriority.HIGH;
    }
    if (norm.includes('med') || norm.includes('medium') || norm === '0') {
      return TaskPriority.MEDIUM;
    }
    if (norm.includes('low') || norm === '-1') {
      return TaskPriority.LOW;
    }
    if (norm.includes('neg') || norm.includes('negligible') || norm === '-2') {
      return TaskPriority.NEGLIGIBLE;
    }
    return TaskPriority.MEDIUM;
  };

  const parseDuration = (text: string): number => {
    const norm = text.toLowerCase().trim();
    if (norm.includes('no length') || norm.includes('no duration') || norm.includes('no leng')) {
      return 0;
    }
    const minsMatch = norm.match(/(\d+)\s*min/);
    if (minsMatch) return parseInt(minsMatch[1], 10);

    const hoursMatch = norm.match(/(\d+(\.\d+)?)\s*hour/);
    if (hoursMatch) return Math.round(parseFloat(hoursMatch[1]) * 60);

    const simpleNum = parseInt(norm.replace(/[^\d]/g, ''), 10);
    return isNaN(simpleNum) ? 0 : simpleNum;
  };

  const parseRecurrenceConfig = (freqRaw: string, strict: boolean) => {
    const norm = freqRaw.toLowerCase().trim();
    if (norm.includes('no repeat') || norm.includes('none') || norm === 'once' || norm === 'no repeat') {
      return { type: 'none' as const };
    }
    if (norm.includes('yearly') || norm === 'annual' || norm === 'every year') {
      return { type: 'interval' as const, interval: 1, unit: 'years' as const };
    }
    if (norm.includes('bimonthly') || norm === 'every 2 months' || norm.includes('bi-monthly')) {
      return { type: 'interval' as const, interval: 2, unit: 'months' as const };
    }
    if (norm.includes('semiannually') || norm.includes('semi-annually') || norm.includes('half-yearly')) {
      return { type: 'interval' as const, interval: 6, unit: 'months' as const };
    }
    if (norm.includes('quarterly')) {
      return { type: 'interval' as const, interval: 3, unit: 'months' as const };
    }
    if (norm.includes('every 3 years') || norm === 'every 3 year') {
      return { type: 'interval' as const, interval: 3, unit: 'years' as const };
    }
    if (norm.includes('every 2 years') || norm === 'every 2 year') {
      return { type: 'interval' as const, interval: 2, unit: 'years' as const };
    }
    if (norm.includes('every 20 years') || norm === 'every 20 year') {
      return { type: 'interval' as const, interval: 20, unit: 'years' as const };
    }
    if (norm.includes('daily') || norm === 'every day') {
      return { type: 'interval' as const, interval: 1, unit: 'days' as const };
    }
    if (norm.includes('every mon')) {
      return { type: 'weekly' as const, weekDays: ['mo'] };
    }
    if (norm.includes('every sat')) {
      return { type: 'weekly' as const, weekDays: ['sa'] };
    }
    if (norm.includes('every fri')) {
      return { type: 'weekly' as const, weekDays: ['fr'] };
    }
    if (norm.includes('weekly')) {
      return { type: 'interval' as const, interval: 1, unit: 'weeks' as const };
    }
    if (norm.includes('1st mon')) {
      return { type: 'monthly-relative' as const, dayInstance: '1st' as const, dayOfWeek: 'mo' };
    }
    if (norm.includes('end of month') || norm.includes('eom')) {
      return { type: 'end-of-month' as const };
    }
    return { type: 'none' as const };
  };

  const parseDueDate = (text: string): Date | null => {
    const norm = text.trim();
    if (!norm || norm.toLowerCase().includes('no due date') || norm.toLowerCase().includes('no-due-date')) {
      return null;
    }
    const dateObj = new Date(norm);
    if (isNaN(dateObj.getTime())) return null;
    return dateObj;
  };

  const parseTags = (tagsText: string, sphereText: string): string[] => {
    const list: string[] = [];
    if (tagsText && !tagsText.toLowerCase().includes('no tags')) {
      tagsText.split(/[,|;/]+/).forEach(s => {
        const cleaned = s.trim();
        if (cleaned) list.push(cleaned);
      });
    }
    if (sphereText && sphereText.toLowerCase() !== 'no context' && !list.includes(sphereText)) {
      list.push(sphereText.trim());
    }
    return list;
  };

  // Drag & Drop / File Handling
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setIsDragging(true);
    } else if (e.type === 'dragleave') {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  };

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        setInputText(text);
      }
    };
    reader.readAsText(file);
  };

  // Processing text lines
  const processRawInput = () => {
    if (!inputText.trim()) return;

    const rawLines = inputText.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
    if (rawLines.length === 0) return;

    // Detect delimiter
    let detectedDelim = ',';
    if (rawLines[0].includes('\t')) {
      detectedDelim = '\t';
    } else if (rawLines[0].includes('|')) {
      detectedDelim = '|';
    } else if (rawLines[0].includes(';')) {
      detectedDelim = ';';
    } else if (!rawLines[0].includes(',') && rawLines[0].split(/\s{2,}/).length > 2) {
      detectedDelim = '  '; // split by double spaces
    }

    setDelimiter(detectedDelim);

    // If double space delimiter, we split on spaces regex
    const separator = detectedDelim === '  ' ? /\s{2,}/ : detectedDelim;

    const firstLineCells = rawLines[0].split(separator).map(cell => cell.trim());
    let computedHeaders = [...firstLineCells];
    let startsFromIndex = 0;

    // Smart headers detection
    const isHeaders = firstLineCells.some(cell => {
      const c = cell.toLowerCase();
      return c.includes('title') || c.includes('name') || c.includes('routine') || c.includes('frequency') || c.includes('priority') || c.includes('duration');
    });

    setHasHeaders(isHeaders);

    if (isHeaders) {
      setColumnNames(computedHeaders);
      startsFromIndex = 1;
    } else {
      setColumnNames(computedHeaders.map((_, idx) => `Column ${idx + 1}`));
    }

    // Attempt automatic column mapping
    const nextMappings: Record<string, number> = {
      title: 0,
      routineName: -1,
      frequencyRaw: -1,
      durationRaw: -1,
      priorityRaw: -1,
      sphereRaw: -1,
      tagsRaw: -1,
      dueDateRaw: -1
    };

    computedHeaders.forEach((header, index) => {
      const cl = header.toLowerCase();
      if (cl.includes('title') || cl.includes('task') || cl.includes('item') || cl === 'name') {
        nextMappings.title = index;
      } else if (cl.includes('routine')) {
        nextMappings.routineName = index;
      } else if (cl.includes('freq') || cl.includes('recurrence') || cl === 'period' || cl === 'type') {
        nextMappings.frequencyRaw = index;
      } else if (cl.includes('dur') || cl.includes('mins') || cl.includes('length') || cl === 'time') {
        nextMappings.durationRaw = index;
      } else if (cl.includes('prio') || cl.includes('level') || cl === 'importance') {
        nextMappings.priorityRaw = index;
      } else if (cl.includes('sphere') || cl.includes('context') || cl === 'area') {
        nextMappings.sphereRaw = index;
      } else if (cl.includes('tag') || cl === 'labels') {
        nextMappings.tagsRaw = index;
      } else if (cl.includes('due') || cl === 'date' || cl.includes('target')) {
        nextMappings.dueDateRaw = index;
      }
    });

    // Make sure we have a title index at least
    if (nextMappings.title === -1) {
      nextMappings.title = 0;
    }

    setMappings(nextMappings);
    
    // Extract rows to preview / analyze
    const linesToParse = rawLines.slice(startsFromIndex);
    const rows = parseRowsByMapping(linesToParse, separator, nextMappings);
    setParsedRows(rows);
    setStep(2);
  };

  const parseRowsByMapping = (lines: string[], separator: string | RegExp, currentMappings: Record<string, number>): ParsedTaskRow[] => {
    // Check if lines are in dense smushed format (e.g. pasted from a web table and cells got merged)
    const routinesList = [
      'Official Weekly Followup', 'Personal Weekly Followup', 
      'Morning Routine', 'Night Routine', 'Driving Routine', 'Weekend Routine', 
      'Personal (R)', 'Official (R)',
      'Personal', 'Official', 'Shopping'
    ];
    
    // Auto-detect if at least one of the first 3 lines looks like a dense smushed format line
    const isDenseFormat = lines.slice(0, 3).some(line => {
      const hasRoutine = routinesList.some(r => line.includes(r));
      const hasManySeparators = (line.match(/[\t|]/g) || []).length > 2;
      return hasRoutine && !hasManySeparators;
    });

    return lines.map((line, index) => {
      let title = '';
      let routineName = '';
      let frequencyRaw = '';
      let durationRaw = '';
      let priorityRaw = '';
      let sphereRaw = '';
      let tagsRaw = '';
      let dueDateRaw = '';
      let cells = [line];

      if (isDenseFormat) {
        // Parse the smushed row
        let workingLine = line.trim();
        
        // 1. Routine Name
        for (const r of routinesList) {
          const idx = workingLine.indexOf(r);
          if (idx !== -1) {
            title = workingLine.substring(0, idx).trim();
            routineName = r;
            workingLine = workingLine.substring(idx + r.length).trim();
            break;
          }
        }
        if (!routineName) {
          title = workingLine;
          workingLine = '';
        }

        // 2. Frequency
        const frequencies = [
          'Quarterly from completion', 'Quarterly', 'Bimonthly', 'Semiannually from completion', 'Semiannually', 
          'End Of Month from completion', 'End Of Month strict', 'End Of Month', 
          'Every Sat', 'Every Fri', 'Every Mon', 'Daily', 'Yearly', 
          'Weekly from completion', 'Every 3 years', 'Every 20 years', 'Every 2 years', 
          'The 1st Mon of each month', 'No Repeat', 'once'
        ];
        for (const f of frequencies) {
          if (workingLine.toLowerCase().startsWith(f.toLowerCase())) {
            frequencyRaw = f;
            workingLine = workingLine.substring(f.length).trim();
            break;
          }
        }

        // 3. Duration
        const durMatch = workingLine.match(/^(\d+\s*mins?|\d+\s*hours?|No Length|No Duration)/i);
        if (durMatch) {
          durationRaw = durMatch[0];
          workingLine = workingLine.substring(durationRaw.length).trim();
        }

        // 4. Date 1 (CreatedAt date fallback inside lines)
        const date1Match = workingLine.match(/^([A-Z][a-z]{2}\s+\d{1,2})(?:,\s*(20\d{2}))?/);
        if (date1Match) {
          const date1 = date1Match[0];
          workingLine = workingLine.substring(date1.length).trim();
        }

        // 5. Priority - support both standard digit+word AND word fallback (preventing ingestion of greedily matched adjacent characters)
        const prioMatch = workingLine.match(/^([3210\-]{1,2}\s+(?:Top|High|Med|Low|Neg)|(?:Top|High|Med|Low|Neg))/i);
        if (prioMatch) {
          priorityRaw = prioMatch[0];
          workingLine = workingLine.substring(priorityRaw.length).trim();
        }

        // 6. Sphere (Area/Context)
        const spheres = ['Finance', 'Personal', 'Investive', 'Official', 'Home', 'Health', 'No Context'];
        for (const s of spheres) {
          if (workingLine.toLowerCase().startsWith(s.toLowerCase())) {
            sphereRaw = s;
            workingLine = workingLine.substring(s.length).trim();
            break;
          }
        }

        // 7. Due Date
        const date2Match = workingLine.match(/^([A-Z][a-z]{2}\s+\d{1,2})(?:,\s*(20\d{2}))?/);
        if (date2Match) {
          dueDateRaw = date2Match[0];
          workingLine = workingLine.substring(date2Match[0].length).trim();
        } else if (workingLine.toLowerCase().startsWith('no due date')) {
          dueDateRaw = 'No Due Date';
          workingLine = workingLine.substring(11).trim();
        }

        // 8. Tags - between Sphere/DueDate and "No Status" or trailing keywords
        const trailKeywords = ['No Status', 'Pending', 'Completed', 'Myself', 'No Goal', 'No Start Date'];
        let tagsEndIdx = workingLine.length;
        for (const kw of trailKeywords) {
          const idx = workingLine.indexOf(kw);
          if (idx !== -1 && idx < tagsEndIdx) {
            tagsEndIdx = idx;
          }
        }
        
        tagsRaw = workingLine.substring(0, tagsEndIdx).trim();
        if (tagsRaw.toLowerCase() === 'no tags') {
          tagsRaw = '';
        }
        
        cells = [title, routineName, frequencyRaw, durationRaw, priorityRaw, sphereRaw, tagsRaw, dueDateRaw];
      } else {
        // Standard split logic
        cells = line.split(separator).map(cell => cell.trim());
        const getVal = (mappingIdx: number) => {
          if (mappingIdx >= 0 && mappingIdx < cells.length) return cells[mappingIdx];
          return '';
        };

        title = getVal(currentMappings.title);
        routineName = getVal(currentMappings.routineName);
        frequencyRaw = getVal(currentMappings.frequencyRaw);
        durationRaw = getVal(currentMappings.durationRaw);
        priorityRaw = getVal(currentMappings.priorityRaw);
        sphereRaw = getVal(currentMappings.sphereRaw);
        tagsRaw = getVal(currentMappings.tagsRaw);
        dueDateRaw = getVal(currentMappings.dueDateRaw);
      }

      // Conversions
      const parsedPriority = parsePriority(priorityRaw);
      const parsedDuration = parseDuration(durationRaw);
      const parsedTags = parseTags(tagsRaw, sphereRaw);
      const parsedDueDate = parseDueDate(dueDateRaw);
      const strictVal = frequencyRaw.toLowerCase().includes('(s)');
      const parsedRecurrenceConfig = parseRecurrenceConfig(frequencyRaw, strictVal);

      return {
        index,
        rawCells: cells,
        title,
        routineName,
        frequencyRaw,
        durationRaw,
        priorityRaw,
        sphereRaw,
        tagsRaw,
        dueDateRaw,
        isValid: title.length > 0,
        selected: title.length > 0,
        parsedPriority,
        parsedDuration,
        parsedTags,
        parsedDueDate,
        parsedRecurrenceType: strictVal ? RecurrenceType.STRICT : RecurrenceType.COMPLETION,
        parsedRecurrenceConfig
      };
    });
  };

  // Recalculates parsed values when mappings are changed
  const handleMappingChange = (key: string, colIdx: number) => {
    const updatedMappings = { ...mappings, [key]: colIdx };
    setMappings(updatedMappings);

    const rawLines = inputText.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
    const linesToParse = rawLines.slice(hasHeaders ? 1 : 0);
    const separator = delimiter === '  ' ? /\s{2,}/ : delimiter;
    
    const rows = parseRowsByMapping(linesToParse, separator, updatedMappings);
    setParsedRows(rows);
  };

  // Submit Bulk Upload handler
  const executeImport = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser) return;

    setImporting(true);
    setStep(4);
    setImportProgress(0);
    setImportLogs(['Initializing bulk task deployment context...']);

    const tasksToDeploy = parsedRows.filter(r => r.selected && r.isValid);
    const totalToImport = tasksToDeploy.length;

    try {
      // 1. Gather unique custom tags & routines to create
      const uniqueTagsToCreate = new Set<string>();
      const uniqueRoutinesToCreate = new Set<string>();

      tasksToDeploy.forEach(t => {
        t.parsedTags.forEach(tg => uniqueTagsToCreate.add(tg));
        if (t.routineName) {
          uniqueRoutinesToCreate.add(t.routineName);
        }
      });

      setImportLogs(prev => [...prev, `Found ${uniqueTagsToCreate.size} tags and ${uniqueRoutinesToCreate.size} routines referenced.`]);

      // 2. Add Missing Tags in Firestore
      let createdTagsCount = 0;
      for (const tagName of Array.from(uniqueTagsToCreate)) {
        const isExist = tags.some(t => t.name.toLowerCase() === tagName.toLowerCase());
        if (!isExist) {
          const spec = DEFAULT_TAG_SPECS[tagName.toLowerCase()] || { color: '#64748b', icon: 'Tag' };
          await metaService.addTag(tagName, spec.color, spec.icon);
          createdTagsCount++;
        }
      }
      setImportLogs(prev => [...prev, `✓ Verified area tags (created ${createdTagsCount} missing tags).`]);

      // 3. Add Missing Routines and build quick Routine matching map
      const routineMap: Record<string, string> = {};
      routines.forEach(r => {
        routineMap[r.title.toLowerCase()] = r.id;
      });

      let createdRoutinesCount = 0;
      for (const routineName of Array.from(uniqueRoutinesToCreate)) {
        if (!routineMap[routineName.toLowerCase()]) {
          const docRef = await routineService.addRoutine({
            title: routineName,
            description: 'Created automatically via bulk custom list import',
            tags: []
          });
          if (docRef) {
            routineMap[routineName.toLowerCase()] = docRef.id;
            createdRoutinesCount++;
          }
        }
      }
      setImportLogs(prev => [...prev, `✓ Aligned custom routines (created ${createdRoutinesCount} missing routines).`]);

      // 4. Batch Upload tasks in small chunks of size 15 for safety
      const chunkSize = 15;
      let successfullyImportedTasks = 0;

      for (let i = 0; i < totalToImport; i += chunkSize) {
        const chunk = tasksToDeploy.slice(i, i + chunkSize);
        
        await Promise.all(chunk.map(async (row) => {
          const isRecurring = row.parsedRecurrenceConfig.type !== 'none';
          
          const taskData = {
            title: row.title,
            type: isRecurring ? TaskType.RECURRING : TaskType.ONE_TIME,
            priority: row.parsedPriority,
            recurrenceType: row.parsedRecurrenceType,
            recurrence: row.parsedRecurrenceConfig,
            tags: row.parsedTags,
            routineId: row.routineName ? (routineMap[row.routineName.toLowerCase()] || '') : '',
            duration: row.parsedDuration,
            status: 'pending' as const,
            history: {},
            userId: activeUser.uid,
            dueDate: row.parsedDueDate ? Timestamp.fromDate(row.parsedDueDate) : null,
            createdAt: serverTimestamp()
          };

          await addDoc(collection(db, 'tasks'), taskData);
          successfullyImportedTasks++;
        }));

        setImportProgress(Math.min(i + chunkSize, totalToImport));
        setImportLogs(prev => [
          ...prev, 
          `Deploying tasks: ${Math.min(i + chunkSize, totalToImport)} / ${totalToImport} complete...`
        ]);
      }

      setImportSummary({
        tasks: successfullyImportedTasks,
        tags: createdTagsCount,
        routines: createdRoutinesCount
      });
      setImportLogs(prev => [...prev, `\n🎉 Workspace imported successfully! Created ${successfullyImportedTasks} tasks.`]);

    } catch (error: any) {
      console.error(error);
      setImportLogs(prev => [...prev, `❌ Error during import: ${error.message || 'Unknown write failure'}`]);
    } finally {
      setImporting(false);
    }
  };

  // Quick preset templates loader
  const loadDemoTemplate = (type: 'tsv' | 'simple') => {
    if (type === 'tsv') {
      setInputText(
        `Title\tRoutine\tFrequency\tDuration\tImportance\tSphere\tTags\tDue Date\n` +
        `Self Declaration AMFI\tPersonal (R)\tYearly\t5 mins\t3 Top\tFinance\tparents, finance\t2024-04-01\n` +
        `Activa 3G Pollution Check\tPersonal (R)\tQuarterly from completion\t10 mins\t3 Top\tNo Context\ttransport\t2025-02-13\n` +
        `Desk Clean\tOfficial (R)\tEnd Of Month from completion\t15 mins\t2 High\tOfficial\toffice, clean\t2024-12-31\n` +
        `Weekly Call\tWeekend Routine\tEvery Fri\t30 mins\t1 Med\tPersonal\tfamily, social\t\n` +
        `Grocery Shopping\tPersonal (R)\tEvery Sat\t2 hours\t-1 Neg\tNo Context\tfood, grocery\t2024-07-06\n` +
        `Daily Selfie (M)\tMorning Routine\tDaily\t1 min\t-1 Neg\tNo Context\tmetrics\t`
      );
    } else {
      setInputText(
        `Grocery Shopping\n` +
        `Review Savings & Mutual Funds\n` +
        `Clean AC Filter\n` +
        `Car tire air check\n` +
        `Renew Health Insurance Maa\n` +
        `Update Resume`
      );
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100]" 
        onClick={onClose}
      />

      {/* Dialog container */}
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        transition={{ type: 'spring', duration: 0.35 }}
        className="relative bg-white shadow-2xl z-[150] w-full max-w-4xl h-[90vh] md:h-[80vh] flex flex-col rounded-none border border-slate-200 overflow-hidden"
      >
        {/* Banner header */}
        <div className="bg-slate-900 text-white p-4 border-b border-slate-950 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-sky-400 shrink-0" />
            <div>
              <h2 className="text-xs font-black tracking-widest uppercase leading-none">Task List Bulk Importer</h2>
              <p className="text-[9px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider">Inject spreadsheets, copy-paste CSV list tables, or plain lists instantly</p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            className="text-slate-400 hover:text-white hover:bg-slate-800 w-8 h-8 flex items-center justify-center transition-all border border-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Master Steps indicators */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex items-center justify-between overflow-x-auto text-[9px] font-bold text-slate-400 uppercase tracking-widest">
          <div className="flex items-center gap-4">
            <span className={`flex items-center gap-1.5 ${step === 1 ? 'text-slate-950 font-black border-b border-slate-950 pb-0.5' : 'text-slate-500'}`}>
              <span className="w-4 h-4 text-[8px] bg-slate-100 flex items-center justify-center border font-mono">1</span>
              Paste Data
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span className={`flex items-center gap-1.5 ${step === 2 ? 'text-slate-950 font-black border-b border-slate-950 pb-0.5' : 'text-slate-500'}`}>
              <span className="w-4 h-4 text-[8px] bg-slate-100 flex items-center justify-center border font-mono">2</span>
              Map Columns
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span className={`flex items-center gap-1.5 ${step === 3 ? 'text-slate-950 font-black border-b border-slate-950 pb-0.5' : 'text-slate-500'}`}>
              <span className="w-4 h-4 text-[8px] bg-slate-100 flex items-center justify-center border font-mono">3</span>
              Verify Rows ({parsedRows.length})
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span className={`flex items-center gap-1.5 ${step === 4 ? 'text-slate-950 font-black border-b border-slate-950 pb-0.5' : 'text-slate-500'}`}>
              <span className="w-4 h-4 text-[8px] bg-slate-100 flex items-center justify-center border font-mono">4</span>
              Complete
            </span>
          </div>
          
          <div className="hidden sm:flex text-slate-400 lowercase font-mono font-semibold">
            authenticated context: {auth.currentUser?.email}
          </div>
        </div>

        {/* Dynamic Step Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-slate-50">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div 
                key="step1" 
                initial={{ opacity: 0, x: -10 }} 
                animate={{ opacity: 1, x: 0 }} 
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4 h-full flex flex-col"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">
                  <div className="md:col-span-2 space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-800 leading-normal">
                      Copy and paste columns from an existing Excel sheet, Google Sheet, or manual text list. 
                      You can also load starter templates to see the formatting.
                    </p>
                    <div className="flex gap-2 text-[8px] uppercase tracking-wider">
                      <button 
                        onClick={() => loadDemoTemplate('tsv')} 
                        className="bg-sky-50 text-sky-700 hover:bg-sky-100 px-3 py-1 border border-sky-200 transition-all font-black"
                      >
                        ⚡ Load Spreadsheet Tabular Sample
                      </button>
                      <button 
                        onClick={() => setShowCategoryImport(true)} 
                        className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 px-3 py-1 border border-emerald-200 transition-all font-black"
                      >
                        + Import categories only
                      </button>
                      <button 
                        onClick={() => loadDemoTemplate('simple')} 
                        className="bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-1 border border-slate-300 transition-all font-black"
                      >
                        ⚡ Load Plain List Sample
                      </button>
                    </div>
                  </div>

                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    className={`border border-dashed p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-all rounded-none ${
                      isDragging 
                        ? 'bg-sky-50 border-sky-400 text-sky-700' 
                        : 'bg-white border-slate-300 hover:border-slate-500 text-slate-500'
                    }`}
                  >
                    <Upload className="w-5 h-5 text-slate-400 mb-1" />
                    <span className="text-[10px] font-black uppercase">Drop file or Select .CSV</span>
                    <span className="text-[8px] text-slate-400 font-semibold uppercase mt-0.5">Plain Text / UTF-8</span>
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      className="hidden" 
                      accept=".csv,.tsv,.txt"
                      onChange={handleFileSelect}
                    />
                  </div>
                </div>

                <div className="flex-1 flex flex-col relative border border-slate-200 min-h-[30vh]">
                  <div className="absolute top-2 right-2 z-10 text-[8px] uppercase font-mono bg-slate-100 px-2 py-0.5 border font-black text-slate-400 pointer-events-none">
                    Raw Data Workspace Area
                  </div>
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="Paste your lines here...&#10;For example:&#10;Task Title 1	Morning Routine	Daily	5 mins	3 Top	Essentials&#10;Task Title 2	Personal (R)	Weekly	2 hours	1 Med	Finance	parents, spouse"
                    className="w-full flex-1 p-4 outline-none font-mono text-[10px] bg-white text-slate-800 resize-none hover:border-slate-400 focus:bg-white"
                  />
                </div>

                <div className="flex justify-end gap-2 shrink-0">
                  <button 
                    disabled={!inputText.trim()}
                    onClick={processRawInput}
                    className={`px-6 py-2.5 font-black text-[9px] uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                      inputText.trim() 
                        ? 'bg-slate-900 text-white hover:bg-slate-800' 
                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    Process Input Rows 
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div 
                key="step2" 
                initial={{ opacity: 0, x: -10 }} 
                animate={{ opacity: 1, x: 0 }} 
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4"
              >
                <div className="bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                    <div>
                      <h3 className="text-[11px] font-black uppercase text-slate-800 tracking-wider">Configure Attribute Mapping</h3>
                      <p className="text-[8.5px] text-slate-500 font-semibold uppercase mt-0.5">Map each target column field to corresponding Task property variables</p>
                    </div>
                    <div className="flex gap-2 items-center text-[10px] font-bold">
                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-600">
                        <input 
                          type="checkbox" 
                          checked={hasHeaders} 
                          onChange={(e) => {
                            setHasHeaders(e.target.checked);
                            // Rerun alignment with custom headers
                            setTimeout(processRawInput, 50);
                          }}
                          className="rounded-none border-slate-300"
                        />
                        First Row contains Headers
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/70 p-3 border border-slate-100">
                    {/* Attributes configuration fields */}
                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Task Title (Required)</label>
                      <select 
                        value={mappings.title} 
                        onChange={(e) => handleMappingChange('title', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-black px-2 py-1.5 outline-none"
                      >
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Linked Routine</label>
                      <select 
                        value={mappings.routineName} 
                        onChange={(e) => handleMappingChange('routineName', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (No Routine) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Frequency / Recurrence</label>
                      <select 
                        value={mappings.frequencyRaw} 
                        onChange={(e) => handleMappingChange('frequencyRaw', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (One-time only) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Duration (mins)</label>
                      <select 
                        value={mappings.durationRaw} 
                        onChange={(e) => handleMappingChange('durationRaw', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (0 mins) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Priority Class</label>
                      <select 
                        value={mappings.priorityRaw} 
                        onChange={(e) => handleMappingChange('priorityRaw', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (Medium default) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Category name</label>
                      <select 
                        value={mappings.sphereRaw} 
                        onChange={(e) => handleMappingChange('sphereRaw', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (No Context) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Comma-separated Tags</label>
                      <select 
                        value={mappings.tagsRaw} 
                        onChange={(e) => handleMappingChange('tagsRaw', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (No tags) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black uppercase text-slate-400 tracking-widest block">Target Due Date</label>
                      <select 
                        value={mappings.dueDateRaw} 
                        onChange={(e) => handleMappingChange('dueDateRaw', parseInt(e.target.value, 10))}
                        className="w-full bg-white border border-slate-300 text-[9px] font-bold px-2 py-1.5 outline-none text-slate-700"
                      >
                        <option value={-1}>-- Ignore (No due date) --</option>
                        {columnNames.map((n, idx) => <option key={idx} value={idx}>{n}</option>)}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 p-4 space-y-2">
                  <h4 className="text-[9px] font-extrabold uppercase text-slate-700 tracking-wider">Preview Parsed alignment Match (Top Row)</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[9px] font-bold text-slate-700">
                      <thead>
                        <tr className="bg-slate-100 border border-slate-200">
                          <th className="p-2 border border-slate-200 text-left">Property Key</th>
                          <th className="p-2 border border-slate-200 text-left">Parsed Demo Value</th>
                          <th className="p-2 border border-slate-200 text-left">Matched Source Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedRows.length > 0 && (() => {
                          const demo = parsedRows[0];
                          return (
                            <>
                              <tr className="border border-slate-150">
                                <td className="p-2 border border-slate-200 bg-slate-50 font-black">Title</td>
                                <td className="p-2 border border-slate-200 text-slate-900 truncate max-w-[150px]">{demo.title || '✕ Missing Title'}</td>
                                <td className="p-2 border border-slate-200 font-mono text-[8px] text-slate-400">Column index {mappings.title}</td>
                              </tr>
                              <tr className="border border-slate-150">
                                <td className="p-2 border border-slate-200 bg-slate-50 font-black">Linked Routine</td>
                                <td className="p-2 border border-slate-200 text-slate-600 truncate max-w-[150px]">{demo.routineName || '--'}</td>
                                <td className="p-2 border border-slate-200 font-mono text-[8px] text-slate-400">Column index {mappings.routineName}</td>
                              </tr>
                              <tr className="border border-slate-150">
                                <td className="p-2 border border-slate-200 bg-slate-50 font-black">Recurrence Config</td>
                                <td className="p-2 border border-slate-200 text-emerald-700">Type: {demo.parsedRecurrenceConfig.type}</td>
                                <td className="p-2 border border-slate-200 font-mono text-[8px] text-slate-400">Column index {mappings.frequencyRaw}</td>
                              </tr>
                              <tr className="border border-slate-150">
                                <td className="p-2 border border-slate-200 bg-slate-50 font-black">Duration (mins)</td>
                                <td className="p-2 border border-slate-200 font-mono text-indigo-700">{demo.parsedDuration} mins ({demo.durationRaw || '0'})</td>
                                <td className="p-2 border border-slate-200 font-mono text-[8px] text-slate-400">Column index {mappings.durationRaw}</td>
                              </tr>
                              <tr className="border border-slate-150">
                                <td className="p-2 border border-slate-200 bg-slate-50 font-black">Priority Class</td>
                                <td className="p-2 border border-slate-200 text-amber-700">Level: {demo.parsedPriority}</td>
                                <td className="p-2 border border-slate-200 font-mono text-[8px] text-slate-400">Column index {mappings.priorityRaw}</td>
                              </tr>
                              <tr className="border border-slate-150">
                                <td className="p-2 border border-slate-200 bg-slate-50 font-black">Area Tags</td>
                                <td className="p-2 border border-slate-200 text-slate-600">{demo.parsedTags.join(', ') || 'No tags'}</td>
                                <td className="p-2 border border-slate-200 font-mono text-[8px] text-slate-400">Column indices {mappings.tagsRaw}, {mappings.sphereRaw}</td>
                              </tr>
                            </>
                          );
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="flex justify-between items-center shrink-0">
                  <button 
                    onClick={() => setStep(1)}
                    className="px-4 py-2 text-[9px] font-black uppercase text-slate-500 hover:text-slate-800 transition-all border border-slate-300"
                  >
                    Back to text data
                  </button>
                  <button 
                    onClick={() => setStep(3)}
                    className="px-6 py-2.5 bg-slate-900 text-white hover:bg-slate-800 font-black text-[9px] uppercase tracking-wider flex items-center gap-1.5 transition-all"
                  >
                    Confirm & Verify Rows ({parsedRows.length})
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div 
                key="step3" 
                initial={{ opacity: 0, x: -10 }} 
                animate={{ opacity: 1, x: 0 }} 
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4 h-full flex flex-col"
              >
                {/* Preview Table Header options */}
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 bg-white border border-slate-200 p-3 shrink-0">
                  <div>
                    <h3 className="text-[10px] font-black uppercase text-slate-800 tracking-wider">Interactive Task Verification</h3>
                    <p className="text-[8px] text-slate-500 font-bold uppercase mt-0.5 tracking-wide">
                      Review alignments, check/uncheck items, edit cells inline.
                    </p>
                  </div>
                  <div className="flex gap-2 text-[8px] font-black uppercase">
                    <button 
                      onClick={() => {
                        setParsedRows(prev => prev.map(r => ({ ...r, selected: true })));
                      }}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 border border-slate-300 transition-all"
                    >
                      Select All
                    </button>
                    <button 
                      onClick={() => {
                        setParsedRows(prev => prev.map(r => ({ ...r, selected: false })));
                      }}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 border border-slate-300 transition-all"
                    >
                      Deselect All
                    </button>
                  </div>
                </div>

                {/* Main Scrollable Data Sandbox Display */}
                <div className="flex-1 min-h-[40vh] bg-white border border-slate-200 overflow-auto scrollbar-hide">
                  <table className="w-full border-collapse text-[9px] font-semibold text-slate-700 leading-normal">
                    <thead className="sticky top-0 bg-slate-100 z-10 shadow-sm border-b border-slate-200">
                      <tr>
                        <th className="p-2.5 text-center w-8">
                          <CheckSquare className="w-4 h-4 mx-auto text-slate-400" />
                        </th>
                        <th className="p-2.5 text-left min-w-[140px]">Task Title</th>
                        <th className="p-2.5 text-left w-24">Routine</th>
                        <th className="p-2.5 text-left w-24">Recurrence</th>
                        <th className="p-2.5 text-left w-16">Duration</th>
                        <th className="p-2.5 text-left w-20">Priority</th>
                        <th className="p-2.5 text-left min-w-[120px]">Area Tags</th>
                        <th className="p-2.5 text-center w-8">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.map((row, idx) => {
                        const badgeObj = PRIORITY_BADGES[row.parsedPriority];
                        const isRecurring = row.parsedRecurrenceConfig.type !== 'none';
                        
                        return (
                          <tr 
                            key={row.index} 
                            className={`transition-all ${
                              row.selected 
                                ? 'bg-white hover:bg-slate-50/70' 
                                : 'bg-slate-50/50 text-slate-400 opacity-60'
                            }`}
                          >
                            <td className="p-2 text-center">
                              <input 
                                type="checkbox"
                                checked={row.selected}
                                disabled={!row.isValid}
                                onChange={(e) => {
                                  setParsedRows(prev => prev.map(r => r.index === row.index ? { ...r, selected: e.target.checked } : r));
                                }}
                                className="rounded-none border-slate-300 mx-auto"
                              />
                            </td>
                            <td className="p-1">
                              <input 
                                type="text"
                                value={row.title}
                                placeholder="Mandatory Title Name"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setParsedRows(prev => prev.map(r => r.index === row.index ? { 
                                    ...r, 
                                    title: val,
                                    isValid: val.trim().length > 0 
                                  } : r));
                                }}
                                className={`w-full bg-slate-50 hover:bg-slate-100 focus:bg-white text-[9px] font-black p-1 border border-transparent focus:border-slate-300 rounded-none ${
                                  !row.isValid ? 'border-rose-400 bg-rose-50' : ''
                                }`}
                              />
                            </td>
                            <td className="p-1">
                              <input 
                                type="text"
                                value={row.routineName}
                                placeholder="None"
                                onChange={(e) => {
                                  setParsedRows(prev => prev.map(r => r.index === row.index ? { ...r, routineName: e.target.value } : r));
                                }}
                                className="w-full bg-transparent hover:bg-slate-100 focus:bg-white text-[9px] p-1 border border-transparent focus:border-slate-300 rounded-none font-bold"
                              />
                            </td>
                            <td className="p-2.5">
                              <span className={`px-1 rounded-none text-[8px] font-bold ${isRecurring ? 'bg-emerald-50 text-emerald-800 border border-emerald-100' : 'bg-slate-100 text-slate-500'}`}>
                                {isRecurring ? row.parsedRecurrenceConfig.type.toUpperCase() : 'ONE-TIME'}
                              </span>
                            </td>
                            <td className="p-1">
                              <input 
                                type="text"
                                value={row.parsedDuration}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10);
                                  setParsedRows(prev => prev.map(r => r.index === row.index ? { ...r, parsedDuration: isNaN(val) ? 0 : val } : r));
                                }}
                                className="w-12 text-center bg-transparent hover:bg-slate-100 focus:bg-white text-[9px] p-1 border border-transparent focus:border-slate-300 rounded-none font-mono font-bold"
                              />
                              <span className="text-[8px] text-slate-400 font-bold lowercase">m</span>
                            </td>
                            <td className="p-2.5">
                              <span className={`px-1.5 py-0.5 border text-[7.5px] font-black uppercase tracking-wider rounded-none ${badgeObj.bg} ${badgeObj.text} ${badgeObj.border}`}>
                                {badgeObj.label}
                              </span>
                            </td>
                            <td className="p-1">
                              <input 
                                type="text"
                                value={row.parsedTags.join(', ')}
                                onChange={(e) => {
                                  const tagsVal = e.target.value.split(',').map(t => t.trim()).filter(Boolean);
                                  setParsedRows(prev => prev.map(r => r.index === row.index ? { ...r, parsedTags: tagsVal } : r));
                                }}
                                className="w-full bg-transparent hover:bg-slate-100 focus:bg-white text-[9px] p-1 border border-transparent focus:border-slate-300 rounded-none font-semibold text-slate-600 truncate"
                              />
                            </td>
                            <td className="p-2.1 text-center">
                              <button 
                                type="button"
                                onClick={() => {
                                  setParsedRows(prev => prev.filter(r => r.index !== row.index));
                                }}
                                className="text-rose-500 hover:text-rose-800 p-1 hover:bg-rose-50 transition-all border border-transparent hover:border-rose-100 rounded-none active:scale-95"
                                title="Remove row"
                              >
                                <Trash2 className="w-3.5 h-3.5 mx-auto" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Summary bar of creations */}
                <div className="bg-slate-900 text-white p-3.5 border-t border-slate-950 flex flex-col sm:flex-row justify-between items-center gap-3 shrink-0">
                  <div className="flex gap-4 text-[9px] font-extrabold uppercase tracking-wide">
                    <div className="flex items-center gap-1.5 border-r border-slate-700 pr-4">
                      <span className="text-sky-300 font-mono text-[11px]">{parsedRows.filter(r => r.selected && r.isValid).length}</span>
                      <span>Tasks to insert</span>
                    </div>

                    <div className="flex items-center gap-1.5 border-r border-slate-700 pr-4">
                      <span className="text-yellow-300 font-mono text-[11px]">
                        {(() => {
                          const tgSet = new Set<string>();
                          parsedRows.filter(r => r.selected && r.isValid).forEach(r => r.parsedTags.forEach(tg => tgSet.add(tg)));
                          return Array.from(tgSet).filter(tg => !tags.some(t => t.name.toLowerCase() === tg.toLowerCase())).length;
                        })()}
                      </span>
                      <span>New tags</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-emerald-300 font-mono text-[11px]">
                        {(() => {
                          const rtSet = new Set<string>();
                          parsedRows.filter(r => r.selected && r.isValid && r.routineName).forEach(r => rtSet.add(r.routineName));
                          return Array.from(rtSet).filter(rt => !routines.some(r => r.title.toLowerCase() === rt.toLowerCase())).length;
                        })()}
                      </span>
                      <span>New routines</span>
                    </div>
                  </div>

                  <div className="flex gap-2 items-center">
                    <button 
                      onClick={() => setStep(2)}
                      className="px-4 py-2 text-[9px] font-black uppercase text-slate-400 hover:text-white transition-all border border-slate-800 hover:bg-slate-800/40"
                    >
                      Step Back
                    </button>
                    <button 
                      disabled={parsedRows.filter(r => r.selected && r.isValid).length === 0}
                      onClick={executeImport}
                      className={`px-6 py-2.5 font-black text-[9px] uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                        parsedRows.filter(r => r.selected && r.isValid).length > 0 
                          ? 'bg-sky-500 text-slate-950 hover:bg-sky-450 font-black' 
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-750'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Start Database Seed Deploy !
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {step === 4 && (
              <motion.div 
                key="step4" 
                initial={{ opacity: 0, x: -10 }} 
                animate={{ opacity: 1, x: 0 }} 
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4 flex flex-col h-full justify-between"
              >
                <div className="bg-white border border-slate-200 p-5 space-y-4 flex-1 flex flex-col overflow-hidden max-h-[50vh]">
                  <div className="flex justify-between items-center shrink-0">
                    <div>
                      <h3 className="text-[11px] font-black uppercase text-slate-800 tracking-wider">Deploy Process & Seed logs</h3>
                      <p className="text-[8.5px] text-slate-500 font-semibold uppercase mt-0.5">Bulk uploads are processed in chunks of 15 to secure db request limits</p>
                    </div>
                    {importing ? (
                      <span className="flex items-center gap-1.5 text-[8.5px] font-mono font-bold text-sky-600 bg-sky-50 border border-sky-100 px-2 py-0.5 shrink-0 uppercase animate-pulse">
                        <RefreshCw className="w-3 h-3 animate-spin text-sky-600" />
                        Writing to DB
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-[8.5px] font-mono font-bold text-emerald-600 bg-emerald-50 border border-emerald-100 px-2 py-0.5 shrink-0 uppercase leading-none">
                        <Check className="w-3 h-3 text-emerald-600" />
                        Seeding Complete
                      </span>
                    )}
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1.5 shrink-0 pt-1">
                    <div className="flex justify-between text-[8px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                      <span>Import Progress Matrix</span>
                      <span>
                        {importProgress} / {parsedRows.filter(r => r.selected && r.isValid).length} Tasks
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-none overflow-hidden border">
                      <div 
                        className="bg-slate-900 h-full transition-all duration-300"
                        style={{ 
                          width: `${parsedRows.filter(r => r.selected && r.isValid).length > 0
                            ? (importProgress / parsedRows.filter(r => r.selected && r.isValid).length) * 100 
                            : 100}%` 
                        }}
                      />
                    </div>
                  </div>

                  {/* Log stream console output */}
                  <div className="flex-1 overflow-y-auto bg-slate-950 font-mono text-[9px] text-slate-400 p-3.5 space-y-1 rounded-none border border-slate-850">
                    {importLogs.map((log, index) => (
                      <div 
                        key={index} 
                        className={`leading-relaxed whitespace-pre-wrap ${
                          log.startsWith('✓') 
                            ? 'text-emerald-400 font-extrabold' 
                            : log.startsWith('🎉')
                              ? 'text-sky-400 font-extrabold text-[10px]'
                              : log.startsWith('❌')
                                ? 'text-rose-400 font-bold'
                                : 'text-slate-300'
                        }`}
                      >
                        {log}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Import Complete banner summary details */}
                {!importing && (
                  <div className="bg-emerald-50 border border-emerald-200 p-4 shrink-0 space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-none bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-4 h-4 text-white" />
                      </div>
                      <div>
                        <h4 className="text-[11px] font-black uppercase text-slate-800 leading-none">List Seeding Successful!</h4>
                        <p className="text-[8.5px] text-slate-500 font-bold uppercase tracking-wider mt-1">Deploy transaction completed successfully</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-[9px] font-mono leading-none">
                      <div className="bg-white border border-emerald-100 p-2 shadow-sm rounded-none">
                        <div className="font-extrabold text-slate-900 text-[12px] mb-1">{importSummary.tasks}</div>
                        <div className="text-slate-400 font-bold uppercase text-[7.5px] tracking-wider">Tasks Added</div>
                      </div>
                      <div className="bg-white border border-emerald-100 p-2 shadow-sm rounded-none">
                        <div className="font-extrabold text-slate-900 text-[12px] mb-1">{importSummary.tags}</div>
                        <div className="text-slate-400 font-bold uppercase text-[7.5px] tracking-wider">Tags Formulated</div>
                      </div>
                      <div className="bg-white border border-emerald-100 p-2 shadow-sm rounded-none">
                        <div className="font-extrabold text-slate-900 text-[12px] mb-1">{importSummary.routines}</div>
                        <div className="text-slate-400 font-bold uppercase text-[7.5px] tracking-wider">Routines Activated</div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex justify-end pt-2 shrink-0">
                  {!importing ? (
                    <button 
                      onClick={() => {
                        onImportComplete();
                        onClose();
                      }}
                      className="px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white font-black text-[9px] uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer shadow-md border"
                    >
                      Exit & Refresh Workspace 
                      <Check className="w-4 h-4" />
                    </button>
                  ) : (
                    <button 
                      disabled
                      className="px-6 py-3 bg-slate-200 text-slate-400 font-black text-[9px] uppercase tracking-wider flex items-center gap-1.5 cursor-not-allowed border"
                    >
                      Writing in Progress...
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
      {showCategoryImport && <CategoryImporter tags={tags} onClose={() => setShowCategoryImport(false)} />}
    </div>
  );
}
