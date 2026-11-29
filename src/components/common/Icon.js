(function (global) {
    const React = global.React;
    const { useEffect, useRef } = React;
    const DietTracker = (global.DietTracker = global.DietTracker || {});

    function Icon({ name, size = 18, className = "" }) {
        const containerRef = useRef(null);

        useEffect(() => {
            const container = containerRef.current;
            if (!container || !global.lucide) return;

            container.innerHTML = "";
            const iconPlaceholder = document.createElement("i");
            iconPlaceholder.setAttribute("data-lucide", name);
            iconPlaceholder.style.width = `${size}px`;
            iconPlaceholder.style.height = `${size}px`;
            iconPlaceholder.className = `inline-block ${className}`.trim();
            container.appendChild(iconPlaceholder);

            global.lucide.createIcons({
                attrs: {
                    class: `lucide lucide-${name} ${className}`.trim()
                },
                nameAttr: "data-lucide"
            });
        }, [name, size, className]);

        return React.createElement("span", {
            ref: containerRef,
            className: "inline-flex items-center justify-center",
            style: { width: size, height: size }
        });
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.Icon = Icon;
})(window);
