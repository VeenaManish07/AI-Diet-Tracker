(function (global) {
    const React = global.React;
    const ReactDOM = global.ReactDOM;
    const { App } = global.DietTracker;

    const root = ReactDOM.createRoot(document.getElementById("root"));
    root.render(React.createElement(App));
})(window);
