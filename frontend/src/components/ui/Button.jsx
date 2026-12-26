import Spinner from "./Spinner.jsx";

const VARIANT_CLASSES = {
  primary:
    "bg-violet-button text-white border border-rim shadow-hard hover:brightness-110 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-violet",
  ghost:
    "bg-transparent text-text border border-rim hover:bg-surface hover:border-violet/45 focus-visible:outline-violet",
  danger:
    "bg-danger text-void border border-danger shadow-hard hover:brightness-110 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-danger",
};

const SIZE_CLASSES = {
  sm: "px-3 py-1.5 text-xs rounded-lg gap-1.5",
  md: "px-4 py-2 text-sm rounded-xl gap-2",
  lg: "px-5 py-2.5 text-base rounded-xl gap-2.5",
};

const Button = ({
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  type = "button",
  className = "",
  children,
  ...props
}) => {
  const isDisabled = Boolean(disabled || loading);
  const variantClasses = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary;
  const sizeClasses = SIZE_CLASSES[size] || SIZE_CLASSES.md;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading ? "true" : undefined}
      className={`inline-flex items-center justify-center font-display font-semibold tracking-tight transition-[background-color,border-color,color,filter,transform,box-shadow] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:translate-x-0 disabled:active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 ${variantClasses} ${sizeClasses} ${className}`.trim()}
      {...props}
    >
      {loading && <Spinner size="sm" label="Loading" />}
      {children}
    </button>
  );
};

export default Button;
