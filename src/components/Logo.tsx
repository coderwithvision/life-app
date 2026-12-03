import React from 'react';
import { Sparkles } from 'lucide-react';

export const Logo = ({ size = 64 }: { size?: number }) => {
  return (
    <div 
      className="relative flex items-center justify-center group cursor-pointer"
      style={{ width: size, height: size }}
    >
      {/* Dynamic Background Glow */}
      <div 
        className="absolute inset-0 rounded-full bg-indigo-500/10 blur-2xl group-hover:bg-indigo-500/20 transition-all duration-1000 animate-pulse"
      />
      
      {/* Abstract Overlapping Elements */}
      <div className="relative w-full h-full transform transition-all duration-700 group-hover:scale-110">
        
        {/* Sphere 1: The Base (Organic Shape) */}
        <div 
          className="absolute top-1 left-2 w-[85%] h-[85%] rounded-[40%_60%_70%_30%/40%_50%_60%_50%] bg-gradient-to-br from-indigo-500/80 to-blue-600/80 blur-[2px] transform rotate-12 animate-blob" 
        />
        
        {/* Sphere 2: Accent (Asymmetric) */}
        <div 
          className="absolute -top-1 -right-1 w-[60%] h-[60%] rounded-[60%_40%_30%_70%/50%_60%_40%_50%] bg-gradient-to-tr from-rose-400/60 to-amber-400/60 mix-blend-overlay transform -rotate-12 animate-blob animation-delay-2000" 
        />

        {/* Sphere 3: Growth (Bottom Left) */}
        <div 
          className="absolute bottom-1 -left-1 w-[50%] h-[50%] rounded-[30%_70%_70%_30%/50%_50%_50%_50%] bg-gradient-to-bl from-emerald-400/40 to-cyan-400/40 transform rotate-45 animate-blob animation-delay-4000" 
        />

        {/* Glossy Core Overlay */}
        <div className="absolute inset-2 rounded-full border border-white/40 bg-white/10 backdrop-blur-[1px] shadow-inner" />
      </div>

      {/* Center Icon (Floating/Elevated) */}
      <div className="absolute z-10 w-[40%] h-[40%] bg-white rounded-2xl flex items-center justify-center shadow-2xl transform -translate-y-1 rotate-3 group-hover:rotate-0 transition-transform duration-500">
        <Sparkles className="w-3/5 h-3/5 text-slate-900 group-hover:text-indigo-600 transition-colors" />
        {/* Inner shadow/depth */}
        <div className="absolute inset-0 rounded-2xl shadow-[inset_0_2.5px_5px_rgba(0,0,0,0.1)]" />
      </div>
      
      {/* Movement Rings */}
      <div className="absolute inset-0 rounded-full border border-slate-900/5 scale-90 group-hover:scale-125 group-hover:opacity-0 transition-all duration-700" />
    </div>
  );
};
