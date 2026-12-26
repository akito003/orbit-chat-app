const GlassPanel = ({ as: Component = "div", className = "", children, ...props }) => {
  return (
    <Component
      className={`glass rounded-2xl text-text ${className}`.trim()}
      {...props}
    >
      {children}
    </Component>
  );
};

export default GlassPanel;
