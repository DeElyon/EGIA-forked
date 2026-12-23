"use client";

/**
 * From Uiverse.io by zanina-yassine - https://uiverse.io/zanina-yassine/warm-bulldog-97
 * MIT License, Copyright (c) zanina-yassine (Yassine Zanina)
 */

import React, { useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface CheckoutFormProps {
  className?: string;
  onApplyCoupon?: (code: string) => void;
  onCheckout?: () => void;
  onQuantityChange?: (delta: number) => void;
  productName?: string;
  productNotes?: string[];
  price?: string;
  subtotal?: string;
  discount?: string;
  shipping?: string;
  total?: string;
}

const cardShadow =
  "0px 187px 75px rgba(0, 0, 0, 0.01), 0px 105px 63px rgba(0, 0, 0, 0.05), 0px 47px 47px rgba(0, 0, 0, 0.09), 0px 12px 26px rgba(0, 0, 0, 0.1)";
const liftShadow =
  "0px 0.5px 0.5px #EFEFEF, 0px 1px 0.5px rgba(239, 239, 239, 0.5)";
const dropShadow =
  "drop-shadow(0px 1px 0px #efefef) drop-shadow(0px 1px 0.5px rgba(239, 239, 239, 0.5))";
const ease = "cubic-bezier(0.15, 0.83, 0.66, 1)";

export function CheckoutForm({
  className,
  onApplyCoupon,
  onCheckout,
  onQuantityChange,
  productName,
  productNotes = [],
  price,
  subtotal,
  discount,
  shipping,
  total,
}: CheckoutFormProps = {}) {
  const [quantity, setQuantity] = useState(0);
  const couponRef = useRef<HTMLInputElement>(null);

  return (
    <div
      data-slot="checkout-form"
      className={cn(
        "egia-checkout-container grid grid-cols-[auto] gap-[5px]",
        className
      )}
    >
      {/* Cart card */}
      <div
        data-slot="checkout-cart-card"
        className="egia-checkout-card egia-checkout-card--cart w-[400px] bg-white rounded-[19px_19px_7px_7px]"
        style={{ boxShadow: cardShadow }}
      >
        <label
          data-slot="checkout-title"
          className="egia-checkout-title w-full h-[40px] relative flex items-center pl-[20px] border-b border-[#efeff3] font-bold text-[11px] text-[#63656b]"
        >
          Your cart
        </label>
        <div className="egia-checkout-products flex flex-col p-[10px]">
          <div
            data-slot="checkout-product"
            className="egia-checkout-product grid grid-cols-[60px_1fr_80px_1fr] gap-[10px]"
          >
            <svg
              fill="none"
              viewBox="0 0 60 60"
              height="60"
              width="60"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect fill="#FFF6EE" rx="8.25" height="60" width="60"></rect>
              <path
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeWidth="2.25"
                stroke="#FF8413"
                fill="#FFB672"
                d="M34.2812 18H25.7189C21.9755 18 18.7931 20.5252 17.6294 24.0434C17.2463 25.2017 17.0547 25.7808 17.536 26.3904C18.0172 27 18.8007 27 20.3675 27H39.6325C41.1993 27 41.9827 27 42.4639 26.3904C42.9453 25.7808 42.7538 25.2017 42.3707 24.0434C41.207 20.5252 38.0246 18 34.2812 18Z"
              ></path>
              <path
                fill="#FFB672"
                d="M18 36H17.25C16.0074 36 15 34.9926 15 33.75C15 32.5074 16.0074 31.5 17.25 31.5H29.0916C29.6839 31.5 30.263 31.6754 30.7557 32.0039L33.668 33.9453C34.1718 34.2812 34.8282 34.2812 35.332 33.9453L38.2443 32.0039C38.7371 31.6754 39.3161 31.5 39.9084 31.5H42.75C43.9926 31.5 45 32.5074 45 33.75C45 34.9926 43.9926 36 42.75 36H42M18 36L18.6479 38.5914C19.1487 40.5947 20.9486 42 23.0135 42H36.9865C39.0514 42 40.8513 40.5947 41.3521 38.5914L42 36M18 36H28.5ZM42 36H39.75Z"
              ></path>
              <path
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeWidth="2.25"
                stroke="#FF8413"
                d="M18 36H17.25C16.0074 36 15 34.9926 15 33.75C15 32.5074 16.0074 31.5 17.25 31.5H29.0916C29.6839 31.5 30.263 31.6754 30.7557 32.0039L33.668 33.9453C34.1718 34.2812 34.8282 34.2812 35.332 33.9453L38.2443 32.0039C38.7371 31.6754 39.3161 31.5 39.9084 31.5H42.75C43.9926 31.5 45 32.5074 45 33.75C45 34.9926 43.9926 36 42.75 36H42M18 36L18.6479 38.5914C19.1487 40.5947 20.9486 42 36.9865 42C39.0514 42 40.8513 40.5947 41.3521 38.5914L42 36M18 36H28.5M42 36H39.75"
              ></path>
              <path
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeWidth="3"
                stroke="#FF8413"
                d="M34.512 22.5H34.4982"
              ></path>
              <path
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeWidth="2.25"
                stroke="#FF8413"
                d="M27.75 21.75L26.25 23.25"
              ></path>
            </svg>
            <div>
              {productName && (
                <span
                  data-slot="checkout-product-name"
                  className="egia-checkout-product-name block text-[13px] font-semibold text-[#47484b] mb-[8px]"
                >
                  {productName}
                </span>
              )}
              {productNotes.map((note, i) => (
                <p
                  key={i}
                  className="egia-checkout-product-note text-[11px] font-semibold text-[#7a7c81]"
                >
                  {note}
                </p>
              ))}
            </div>
            <div
              data-slot="checkout-quantity"
              className="egia-checkout-quantity h-[30px] grid grid-cols-[1fr_1fr_1fr] mx-auto bg-white border border-[#e5e5e5] rounded-[7px]"
              style={{ filter: dropShadow }}
            >
              <button
                type="button"
                data-slot="checkout-quantity-btn"
                disabled={quantity <= 0}
                onClick={() => {
                  if (quantity > 0) {
                    setQuantity(quantity - 1);
                    onQuantityChange?.(-1);
                  }
                }}
                className="egia-checkout-quantity-btn w-[30px] h-[30px] flex items-center justify-center border-0 outline-none bg-transparent pb-[2px]"
                aria-label="Decrease quantity"
              >
                <svg
                  fill="none"
                  viewBox="0 0 24 24"
                  height="14"
                  width="14"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeWidth="2.5"
                    stroke="#47484b"
                    d="M20 12L4 12"
                  ></path>
                </svg>
              </button>
              <label
                data-slot="checkout-quantity-value"
                className="egia-checkout-quantity-value w-[20px] h-[30px] flex items-center justify-center pb-[2px] text-[15px] font-bold text-[#47484b]"
              >
                {quantity}
              </label>
              <button
                type="button"
                data-slot="checkout-quantity-btn"
                onClick={() => {
                  setQuantity(quantity + 1);
                  onQuantityChange?.(1);
                }}
                className="egia-checkout-quantity-btn w-[30px] h-[30px] flex items-center justify-center border-0 outline-none bg-transparent pb-[2px]"
                aria-label="Increase quantity"
              >
                <svg
                  fill="none"
                  viewBox="0 0 24 24"
                  height="14"
                  width="14"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeWidth="2.5"
                    stroke="#47484b"
                    d="M12 4V20M20 12H4"
                  ></path>
                </svg>
              </button>
            </div>
            {price && (
              <label
                data-slot="checkout-price"
                className="egia-checkout-price egia-checkout-price--small text-[15px] mt-0 mr-0 mb-auto ml-auto"
              >
                {price}
              </label>
            )}
          </div>
        </div>
      </div>

      {/* Coupons card */}
      <div
        data-slot="checkout-coupons-card"
        className="egia-checkout-card egia-checkout-card--coupons w-[400px] bg-white rounded-[7px]"
        style={{ boxShadow: cardShadow }}
      >
        <label
          data-slot="checkout-title"
          className="egia-checkout-title w-full h-[40px] relative flex items-center pl-[20px] border-b border-[#efeff3] font-bold text-[11px] text-[#63656b]"
        >
          Apply coupons
        </label>
        <form
          data-slot="checkout-coupon-form"
          className="egia-checkout-coupon-form grid grid-cols-[1fr_80px] gap-[10px] p-[10px]"
          onSubmit={(e) => {
            e.preventDefault();
            const code = couponRef.current?.value ?? "";
            if (code && onApplyCoupon) {
              onApplyCoupon(code);
            }
          }}
        >
          <input
            data-slot="checkout-input-field"
            ref={couponRef}
            type="text"
            placeholder=""
            className="egia-checkout-input-field h-[36px] pl-[12px] rounded-[5px] outline-none border border-[#e5e5e5] focus:border-transparent focus:ring-4 focus:ring-[#242424] focus:bg-transparent"
            style={{ filter: dropShadow, transition: `all 0.3s ${ease}` }}
          />
          <button
            type="submit"
            data-slot="checkout-coupon-button"
            className="egia-checkout-coupon-button flex flex-row items-center justify-center gap-[10px] w-full h-[36px] px-[18px] bg-gradient-to-b from-[#4480FF] via-[#115DFC] to-[#0550ED] rounded-[5px] border-0 font-normal font-semibold text-[12px] leading-[15px] text-white"
            style={{ boxShadow: liftShadow }}
          >
            Apply
          </button>
        </form>
      </div>

      {/* Checkout card */}
      <div
        data-slot="checkout-checkout-card"
        className="egia-checkout-card egia-checkout-card--checkout w-[400px] bg-white rounded-[9px_9px_19px_19px]"
        style={{ boxShadow: cardShadow }}
      >
        <label
          data-slot="checkout-title"
          className="egia-checkout-title w-full h-[40px] relative flex items-center pl-[20px] border-b border-[#efeff3] font-bold text-[11px] text-[#63656b]"
        >
          Checkout
        </label>
        <div
          data-slot="checkout-details"
          className="egia-checkout-details grid grid-cols-[3fr_1fr] p-[10px] gap-[5px]"
        >
          {subtotal && (
            <>
              <span
                data-slot="checkout-detail-label"
                className="egia-checkout-detail-label mt-auto mr-auto mb-auto ml-0 text-[11px] font-bold text-[#707175]"
              >
                Your cart subtotal:
              </span>
              <span
                data-slot="checkout-detail-value"
                className="egia-checkout-detail-value mt-auto mr-0 mb-auto ml-auto text-[13px] font-semibold text-[#47484b]"
              >
                {subtotal}
              </span>
            </>
          )}
          {discount && (
            <>
              <span
                data-slot="checkout-detail-label"
                className="egia-checkout-detail-label mt-auto mr-auto mb-auto ml-0 text-[11px] font-bold text-[#707175]"
              >
                Discount through applied coupons:
              </span>
              <span
                data-slot="checkout-detail-value"
                className="egia-checkout-detail-value mt-auto mr-0 mb-auto ml-auto text-[13px] font-semibold text-[#47484b]"
              >
                {discount}
              </span>
            </>
          )}
          {shipping && (
            <>
              <span
                data-slot="checkout-detail-label"
                className="egia-checkout-detail-label mt-auto mr-auto mb-auto ml-0 text-[11px] font-bold text-[#707175]"
              >
                Shipping fees:
              </span>
              <span
                data-slot="checkout-detail-value"
                className="egia-checkout-detail-value mt-auto mr-0 mb-auto ml-auto text-[13px] font-semibold text-[#47484b]"
              >
                {shipping}
              </span>
            </>
          )}
        </div>
        <div
          data-slot="checkout-footer"
          className="egia-checkout-footer flex items-center justify-between pt-[10px] pr-[10px] pb-[10px] pl-[20px] bg-[#efeff3]"
        >
          {total && (
            <label
              data-slot="checkout-price"
              className="egia-checkout-price relative text-[22px] text-[#2B2B2F] font-black"
            >
              <sup className="text-[13px]">$</sup>{total}
            </label>
          )}
          <button
            type="button"
            data-slot="checkout-btn"
            onClick={onCheckout}
            className="egia-checkout-btn flex flex-row items-center justify-center w-[150px] h-[36px] bg-gradient-to-b from-[#4480FF] via-[#115DFC] to-[#0550ED] rounded-[7px] border-0 outline-none text-white text-[13px] font-semibold"
            style={{
              boxShadow: liftShadow,
              transition: `all 0.3s ${ease}`,
            }}
          >
            Checkout
          </button>
        </div>
      </div>
    </div>
  );
}
