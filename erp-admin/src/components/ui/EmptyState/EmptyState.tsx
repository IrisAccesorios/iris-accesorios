"use client";

import { EmptyStateProps } from "./EmptyState.types";

const EmptyState = ({
  image,
  title,
  description,
  helperText,
  buttonText,
  onButtonClick,
  className = "",
}: EmptyStateProps) => {
  return (
    <div
      className={`
        flex
        flex-col
        items-center
        justify-center
        py-10
        px-6
        text-center
        ${className}
      `}
    >
      {/* Imagen */}
      <div
        
        className="
        
          mb-8
          flex
          items-center
          justify-center
          
        "
      >
        <div className="text-brand-primary w-[112px] h-[112px] flex items-center justify-center">
          {image} 
        </div>
      </div>

      {/* Título */}
      <h2
        className="
          text-[22px]
          font-bold
          leading-[30px]
          text-brand-text-oscuro
        "
      >
        {title}
      </h2>

      {/* Descripción */}
      <p
        className="
          mt-2
          max-w-[520px]
          text-[16px]
          leading-[28px]
          text-brand-text-oscuro/70
        "
      >
        {description}
      </p>

      {/* Mensaje informativo */}
      {helperText && (
        <div
          className="
            mt-6
            flex
            items-center
            justify-center
            gap-2
            h-[32px]
            rounded-full
            bg-brand-primary/15
            px-4
            text-[12px]
            text-brand-text-oscuro
          "
        >
          <span
            className="
              flex
              h-[14px]
              w-[14px]
              items-center
              justify-center
              rounded-full
              border
              border-brand-primary
              text-[9px]
              font-bold
              text-brand-primary
            "
          >
            i
          </span>

          {helperText}
        </div>
      )}

      {/* Botón */}
      {buttonText && (
        <button
          type="button"
          onClick={onButtonClick}
          className="
            mt-5
            h-[40px]
            w-[170px]
            rounded-[4px]
            bg-brand-primary
            text-[14px]
            font-semibold
            text-brand-text-claro
            transition-colors
            hover:bg-brand-primary-hover
          "
        >
          {buttonText}
        </button>
      )}
    </div>
  );
};

export default EmptyState;
