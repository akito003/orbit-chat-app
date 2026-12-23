const SIZE_MAP = {
  sm: { "--spinner-size": "16px", "--spinner-thickness": "2px" },
  md: { "--spinner-size": "22px", "--spinner-thickness": "2.5px" },
  lg: { "--spinner-size": "32px", "--spinner-thickness": "3px" },
};

const Spinner = ({ size = "md", label = "Loading", className = "", style }) => {
  const sizeVars = SIZE_MAP[size] || SIZE_MAP.md;

  return (
    <progress
      aria-label={label}
      className={`orbit-spinner shrink-0 ${className}`.trim()}
      style={{ ...sizeVars, ...style }}
    />
  );
};

export default Spinner;
