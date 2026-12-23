"use client";

import React, { useState, useEffect } from "react";
import { cn } from "@/lib/utils";

interface SplitFormProps {
    title?: string;
    subtitle?: string;
    formTitle?: string;
    emailLabel?: string;
    passwordLabel?: string;
    rememberText?: string;
    forgotText?: string;
    buttonText?: string;
    appLogo?: string;
    images?: string[];
    imageChangeInterval?: number;
    onSubmit?: (data: { email: string; password: string; remember: boolean }) => void;
    maxWidth?: string;
    height?: string;
    backgroundColor?: string;
    leftPanelBgColor?: string;
    leftPanelTextColor?: string;
    leftPanelSubtitleColor?: string;
    imageOpacity?: number;
    imageScale?: number;
    indicatorActiveColor?: string;
    indicatorInactiveColor?: string;
    formTitleColor?: string;
    labelColor?: string;
    inputBgColor?: string;
    inputFocusBgColor?: string;
    inputFocusRingColor?: string;
    buttonBgColor?: string;
    buttonTextColor?: string;
    className?: string;
}

export const SplitForm: React.FC<SplitFormProps> = ({
    title,
    subtitle,
    formTitle,
    emailLabel,
    passwordLabel,
    rememberText,
    forgotText,
    buttonText,
    appLogo,
    images = [
        "https://images.unsplash.com/photo-1509062522246-3755977927d7?q=80&w=1000&auto=format&fit=crop",
        "https://images.unsplash.com/photo-1523050854058-8df90110c9f1?q=80&w=1000&auto=format&fit=crop",
        "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?q=80&w=1000&auto=format&fit=crop",
    ],
    imageChangeInterval = 3000,
    onSubmit,
    maxWidth = "56rem",
    height = "500px",
    backgroundColor = "#ffffff",
    leftPanelBgColor = "#000000",
    leftPanelTextColor = "#ffffff",
    leftPanelSubtitleColor = "#d1d5db",
    imageOpacity = 0.6,
    imageScale = 1.1,
    indicatorActiveColor = "#ffffff",
    indicatorInactiveColor = "rgba(255, 255, 255, 0.5)",
    formTitleColor = "#1f2937",
    labelColor = "#4b5563",
    inputBgColor = "#f9fafb",
    inputFocusBgColor = "#ffffff",
    inputFocusRingColor = "#000000",
    buttonBgColor = "#000000",
    buttonTextColor = "#ffffff",
    className = "",
}) => {
    const [currentImageIndex, setCurrentImageIndex] = useState(0);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [remember, setRemember] = useState(false);

    useEffect(() => {
        if (images.length === 0) return;
        const interval = setInterval(() => {
            setCurrentImageIndex((prev) => (prev + 1) % images.length);
        }, imageChangeInterval);
        return () => clearInterval(interval);
    }, [images.length, imageChangeInterval]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSubmit?.({ email, password, remember });
    };

    return (
        <div className="min-h-screen w-full bg-white flex items-center justify-center p-8 text-black">
            <div
                className={`w-full rounded-3xl shadow-2xl overflow-hidden flex flex-col md:flex-row ${className}`}
                style={{
                    maxWidth,
                    height,
                    backgroundColor,
                }}
            >
                <div
                    className="md:w-1/2 relative p-8 flex flex-col justify-between overflow-hidden group"
                    style={{
                        backgroundColor: leftPanelBgColor,
                        color: leftPanelTextColor,
                    }}
                >
                    {images.length > 0 && (
                        <img
                            key={currentImageIndex}
                            src={images[currentImageIndex]}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover transition-transform duration-700"
                            style={{
                                opacity: imageOpacity,
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.transform = `scale(${imageScale})`;
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.transform = "scale(1)";
                            }}
                        />
                    )}
                    {appLogo && (
                        <div className="relative z-10 mb-6 flex items-center justify-center">
                            <img
                                src={appLogo}
                                alt="App logo"
                                className="h-12 w-auto object-contain"
                            />
                        </div>
                    )}
                    <div className="relative z-10">
                        {title && <h3 className="text-3xl font-bold">{title}</h3>}
                        {subtitle && (
                            <p className="mt-2" style={{ color: leftPanelSubtitleColor }}>
                                {subtitle}
                            </p>
                        )}
                    </div>
                    {images.length > 0 && (
                        <div className="relative z-10 flex gap-2">
                            {images.map((_, index) => (
                                <div
                                    key={index}
                                    className="w-2 h-2 rounded-full transition-all duration-300"
                                    style={{
                                        backgroundColor: index === currentImageIndex ? indicatorActiveColor : indicatorInactiveColor,
                                    }}
                                />
                            ))}
                        </div>
                    )}
                </div>

                <div className="md:w-1/2 p-12 flex flex-col justify-center">
                    {formTitle && (
                        <h4 className="text-2xl font-bold mb-6" style={{ color: formTitleColor }}>
                            {formTitle}
                        </h4>
                    )}
                    <form onSubmit={handleSubmit} className="space-y-4">
                        {emailLabel && (
                            <div className="space-y-1">
                                <label className="text-sm font-semibold" style={{ color: labelColor }}>
                                    {emailLabel}
                                </label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full border-gray-200 rounded-lg transition-all p-3 focus:ring-2 focus:border-transparent"
                                    style={{
                                        backgroundColor: inputBgColor,
                                    }}
                                    onFocus={(e) => {
                                        e.currentTarget.style.backgroundColor = inputFocusBgColor;
                                    }}
                                    onBlur={(e) => {
                                        e.currentTarget.style.backgroundColor = inputBgColor;
                                    }}
                                />
                            </div>
                        )}
                        {passwordLabel && (
                            <div className="space-y-1">
                                <label className="text-sm font-semibold" style={{ color: labelColor }}>
                                    {passwordLabel}
                                </label>
                                <input
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="w-full border-gray-200 rounded-lg transition-all p-3 focus:ring-2 focus:border-transparent"
                                    style={{
                                        backgroundColor: inputBgColor,
                                    }}
                                    onFocus={(e) => {
                                        e.currentTarget.style.backgroundColor = inputFocusBgColor;
                                    }}
                                    onBlur={(e) => {
                                        e.currentTarget.style.backgroundColor = inputBgColor;
                                    }}
                                />
                            </div>
                        )}
                        <div className="flex justify-between items-center text-sm pt-2">
                            {rememberText && (
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={remember}
                                        onChange={(e) => setRemember(e.target.checked)}
                                        className="rounded border-gray-300 text-black focus:ring-black"
                                    />
                                    <span className="text-gray-500">{rememberText}</span>
                                </label>
                            )}
                            {forgotText && (
                                <a href="#" className="font-semibold underline">{forgotText}</a>
                            )}
                        </div>
                        <button
                            type="submit"
                            className="w-full py-3 rounded-lg font-bold hover:opacity-80 transition-opacity mt-4"
                            style={{
                                backgroundColor: buttonBgColor,
                                color: buttonTextColor,
                            }}
                        >
                            {buttonText || "Sign In"}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};
