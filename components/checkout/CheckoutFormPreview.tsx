"use client";

import { CheckoutForm } from "@/components/checkout/CheckoutForm";

export default function CheckoutFormPreview() {
    return (
        <div className="flex items-center justify-center min-h-[400px] bg-[#f5f5f7] p-8">
            <CheckoutForm />
        </div>
    );
}
