'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, MessageSquare, Paperclip, Send } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DockChatProps {
    position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
    buttonSize?: number;
    chatWidth?: number;
    chatHeight?: number;
    title?: string;
    subtitle?: string;
    buttonColor?: string;
    className?: string;
    onOpenChange?: (open: boolean) => void;
}

export const DockChat: React.FC<DockChatProps> = ({
    position = 'bottom-right',
    buttonSize = 56,
    chatWidth = 320,
    chatHeight = 384,
    title,
    subtitle,
    buttonColor = "#4f46e5",
    className,
    onOpenChange
}) => {
    const [isOpen, setIsOpen] = useState(false);

    const handleToggle = () => {
        const newState = !isOpen;
        setIsOpen(newState);
        onOpenChange?.(newState);
    };

    const positionClasses = {
        'bottom-right': 'bottom-8 right-8',
        'bottom-left': 'bottom-8 left-8',
        'top-right': 'top-8 right-8',
        'top-left': 'top-8 left-8'
    };

    const chatPositionClasses = {
        'bottom-right': 'bottom-24 right-8',
        'bottom-left': 'bottom-24 left-8',
        'top-right': 'top-24 right-8',
        'top-left': 'top-24 left-8'
    };

    return (
        <div className={cn("relative w-full h-[500px] bg-neutral-950/50 rounded-xl overflow-hidden border border-neutral-800", className)}>
            <p className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-neutral-600">
                Site Content Area
            </p>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ y: 100, opacity: 0, scale: 0.9 }}
                        animate={{ y: 0, opacity: 1, scale: 1 }}
                        exit={{ y: 100, opacity: 0, scale: 0.9 }}
                        transition={{ type: "spring", damping: 20, stiffness: 300 }}
                        className={cn(
                            "absolute bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden",
                            chatPositionClasses[position]
                        )}
                        style={{ width: chatWidth, height: chatHeight }}
                    >
                        <div
                            className="p-4 text-white flex justify-between items-center"
                            style={{ backgroundColor: buttonColor }}
                        >
                            {title && <h4 className="font-semibold">{title}</h4>}
                            <button onClick={handleToggle}>
                                <X size={18} />
                            </button>
                        </div>

                        {/* Chat Content */}
                        <div className="flex-1 flex flex-col">
                            {/* Messages Area - populated by consumer */}
                            <div className="flex-1 p-4 overflow-y-auto">
                                <div className="space-y-4">
                                    {/* Messages rendered by consumer */}
                                </div>
                            </div>

                            {/* Input Area */}
                            <div className="p-4 border-t dark:border-neutral-800">
                                <div className="flex items-center gap-2">
                                    <button className="p-2 text-neutral-500 hover:text-neutral-700">
                                        <Paperclip size={18} />
                                    </button>
                                    <input
                                        type="text"
                                        placeholder=""
                                        className="flex-1 bg-transparent border-none focus:outline-none text-sm"
                                    />
                                    <button
                                        className="p-2 rounded-full text-white"
                                        style={{ backgroundColor: buttonColor }}
                                    >
                                        <Send size={18} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <motion.button
                onClick={handleToggle}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className={cn(
                    "absolute rounded-full shadow-lg flex items-center justify-center text-white z-20",
                    positionClasses[position]
                )}
                style={{
                    width: buttonSize,
                    height: buttonSize,
                    backgroundColor: buttonColor
                }}
            >
                <AnimatePresence mode="wait">
                    {isOpen ? (
                        <motion.div
                            key="close"
                            initial={{ rotate: -90, opacity: 0 }}
                            animate={{ rotate: 0, opacity: 1 }}
                            exit={{ rotate: 90, opacity: 0 }}
                        >
                            <X size={24} />
                        </motion.div>
                    ) : (
                        <motion.div
                            key="open"
                            initial={{ rotate: 90, opacity: 0 }}
                            animate={{ rotate: 0, opacity: 1 }}
                            exit={{ rotate: -90, opacity: 0 }}
                        >
                            <MessageSquare size={24} fill="currentColor" />
                        </motion.div>
                    )}
                </AnimatePresence>
            </motion.button>
        </div>
    );
};
